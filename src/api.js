'use strict';

// OpenAI-compatible chat completions with streaming + tool calling.
// Works with DeepSeek, OpenRouter, Groq, Ollama and any compatible endpoint.
async function chatStream({ baseUrl, apiKey, model, messages, tools, onToken }) {
  const url = baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  async function attempt(withUsage) {
    const body = { model, messages, tools, stream: true };
    if (withUsage) body.stream_options = { include_usage: true };
    return fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  }

  let res = await attempt(true);
  if (res.status === 400) res = await attempt(false); // some endpoints reject stream_options
  if (!res.ok) {
    const text = (await res.text().catch(() => '')).slice(0, 500);
    throw new Error(`API error ${res.status} from ${baseUrl}: ${text}`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    const data = await res.json();
    const msg = data.choices?.[0]?.message || {};
    if (msg.content && onToken) onToken(msg.content);
    return { content: msg.content || '', toolCalls: normalizeToolCalls(msg.tool_calls), usage: data.usage || null };
  }

  let content = '';
  let usage = null;
  const calls = new Map(); // index -> {id, name, arguments}
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      let data;
      try { data = JSON.parse(payload); } catch { continue; }
      if (data.usage) usage = data.usage;
      const delta = data.choices?.[0]?.delta || {};
      if (delta.content) { content += delta.content; if (onToken) onToken(delta.content); }
      for (const tc of delta.tool_calls || []) {
        const idx = tc.index ?? 0;
        if (!calls.has(idx)) calls.set(idx, { id: '', name: '', arguments: '' });
        const entry = calls.get(idx);
        if (tc.id) entry.id = tc.id;
        if (tc.function?.name) entry.name += tc.function.name;
        if (tc.function?.arguments) entry.arguments += tc.function.arguments;
      }
    }
  }
  const toolCalls = [...calls.values()].filter((c) => c.name).map((c, i) => ({
    id: c.id || `call_${i}`,
    type: 'function',
    function: { name: c.name, arguments: c.arguments || '{}' },
  }));
  return { content, toolCalls, usage };
}

function normalizeToolCalls(toolCalls) {
  return (toolCalls || []).map((c, i) => ({
    id: c.id || `call_${i}`,
    type: 'function',
    function: { name: c.function?.name || '', arguments: typeof c.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function?.arguments || {}) },
  })).filter((c) => c.function.name);
}

module.exports = { chatStream };
