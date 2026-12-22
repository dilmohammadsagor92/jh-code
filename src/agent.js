'use strict';
const fs = require('fs');
const path = require('path');
const { chatStream } = require('./api');
const { toolsForMode, executeTool, parseToolArgs } = require('./tools');
const { estimateCost } = require('./config');

function systemPrompt(root, mode) {
  let prompt = `You are JH Code, an AI coding agent running in the user's project folder: ${root}
Mode: ${mode}${mode === 'plan' ? ' (read-only: explore and propose a plan, never edit files or run commands)' : ' (you may edit files and run commands; the user approves each write/command)'}.
Use tools to inspect the project before answering about it. Keep changes minimal and complete. Never read or reveal secret/credential files (.env, keys) — tools block them. If the user rejects an action, do not retry it.`;
  const agentsFile = path.join(root, 'AGENTS.md');
  if (fs.existsSync(agentsFile)) {
    try {
      const text = fs.readFileSync(agentsFile, 'utf8').slice(0, 20000);
      prompt += `\n\nProject instructions from AGENTS.md:\n${text}`;
    } catch { /* ignore */ }
  }
  return prompt;
}

// Runs one user turn: model <-> tools loop until a final text answer.
// io: { onToken(text), onTool(name, args), approve(description)->bool, onUsage(usage, cost) }
async function runTurn({ settings, root, mode, messages, io }) {
  const history = [{ role: 'system', content: systemPrompt(root, mode) }, ...messages];
  for (let step = 0; step < 25; step++) {
    const { content, toolCalls, usage } = await chatStream({
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
      model: settings.model,
      messages: history,
      tools: toolsForMode(mode),
      onToken: io.onToken,
    });
    if (usage && io.onUsage) io.onUsage(usage, estimateCost(settings.providerName, settings.model, usage));

    const assistantMsg = { role: 'assistant', content: content || '' };
    if (toolCalls.length) assistantMsg.tool_calls = toolCalls;
    history.push(assistantMsg);
    messages.push(assistantMsg);
    if (!toolCalls.length) return content;

    for (const call of toolCalls) {
      const args = parseToolArgs(call.function.arguments);
      if (io.onTool) io.onTool(call.function.name, args);
      const result = await executeTool(call.function.name, args, { root, mode, approve: io.approve });
      const toolMsg = { role: 'tool', tool_call_id: call.id, content: String(result) };
      history.push(toolMsg);
      messages.push(toolMsg);
    }
  }
  return '(stopped: too many tool steps in one turn)';
}

module.exports = { runTurn, systemPrompt };
