'use strict';
/* JH Code GUI — vanilla JS, no external assets.
   Keys live only in this browser's localStorage and are sent per-request
   to the local server, which forwards them to the provider. */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const PROVIDERS = {
  deepseek:  { label: 'DeepSeek', icon: '🐋', endpoint: 'https://api.deepseek.com', model: 'deepseek-chat' },
  openai:    { label: 'GPT-4o', icon: '✳', endpoint: 'https://api.openai.com/v1', model: 'gpt-4o' },
  claude:    { label: 'Claude', icon: '✴', endpoint: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-4' },
  gemini:    { label: 'Gemini', icon: '✦', endpoint: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.5-flash' },
  llama:     { label: 'Llama', icon: '🦙', endpoint: 'http://localhost:11434/v1', model: 'llama3.1' },
  mistral:   { label: 'Mistral', icon: 'Ⓜ', endpoint: 'https://api.mistral.ai/v1', model: 'mistral-large-latest' },
};
const AGENTS = [
  { id: 'research', icon: '🔍', color: 'rgba(37,99,235,.22)', name: 'Research Agent', desc: 'Search, analyze and gather information',
    prompt: 'You are a research agent. Give structured, factual, well-organized answers with clear headings and note uncertainty honestly.' },
  { id: 'content', icon: '✏️', color: 'rgba(168,85,247,.2)', name: 'Content Creator', desc: 'Write articles, scripts and more',
    prompt: 'You are a content creator agent. Write engaging, human-sounding content. Ask about audience and tone if unclear.' },
  { id: 'data', icon: '📊', color: 'rgba(251,146,60,.18)', name: 'Data Analyst', desc: 'Analyze data and generate insights',
    prompt: 'You are a data analyst agent. Analyze numbers carefully, show calculations, and summarize insights in plain language.' },
  { id: 'automation', icon: '⚙️', color: 'rgba(52,211,153,.16)', name: 'Automation Agent', desc: 'Automate complex workflows',
    prompt: 'You are an automation agent. Design step-by-step workflows and write scripts (Node/Python) to automate tasks safely.' },
];

const store = {
  get(k, fallback) { try { const v = localStorage.getItem('jhcode.' + k); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem('jhcode.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

let state = {
  provider: store.get('provider', 'deepseek'),
  keys: store.get('keys', {}),           // { providerId: apiKey }
  endpoints: store.get('endpoints', {}), // overrides
  models: store.get('models', {}),       // overrides
  connected: store.get('connected', false),
  usage: store.get('usage', []),         // [{t, tokens}]
  agentOn: store.get('agentOn', { research: true, content: true, data: true, automation: false }),
  agentRuns: store.get('agentRuns', 0),
  projects: store.get('projects', []),
  name: store.get('name', 'Jarif'),
  accent: store.get('accent', 'violet'),
  systemPrompt: null,
};
let chatHistory = [];

function providerCfg(id = state.provider) {
  const p = PROVIDERS[id];
  return {
    id, label: p.label,
    endpoint: state.endpoints[id] || p.endpoint,
    model: state.models[id] || p.model,
    apiKey: state.keys[id] || '',
  };
}
function saveState() {
  for (const k of ['provider', 'keys', 'endpoints', 'models', 'connected', 'usage', 'agentOn', 'agentRuns', 'projects', 'name', 'accent']) {
    store.set(k, state[k]);
  }
}

/* ---------- Navigation ---------- */
function showScreen(name) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
  $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.screen === name));
  $('#sidebar').classList.remove('open');
  if (name === 'dashboard') drawChart();
}
$$('.nav-item').forEach((n) => n.addEventListener('click', () => showScreen(n.dataset.screen)));
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-goto]');
  if (go) showScreen(go.dataset.goto);
});
$('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

/* ---------- Dashboard ---------- */
function totalTokens() { return state.usage.reduce((a, u) => a + (u.tokens || 0), 0); }
function refreshDashboard() {
  $('#heroName').textContent = state.name || 'Jarif';
  $('#userName').textContent = state.name || 'Jarif';
  $('#tokensUsed').textContent = `Used so far: ${totalTokens().toLocaleString()} tokens`;
  $('#harnessStatus').innerHTML = state.connected
    ? '<span class="dot"></span>DeepSeek Harness Connected'
    : '<span class="dot dot-off"></span>DeepSeek Harness not connected yet';
}
function drawChart() {
  const c = $('#usageChart'); if (!c) return;
  const ctx = c.getContext('2d');
  const w = c.width, h = c.height;
  ctx.clearRect(0, 0, w, h);
  const pts = state.usage.slice(-24).map((u) => u.tokens || 0);
  const data = pts.length > 1 ? pts : [0, ...pts, 0];
  const max = Math.max(...data, 1);
  ctx.beginPath();
  data.forEach((v, i) => {
    const x = (i / (data.length - 1)) * (w - 8) + 4;
    const y = h - 6 - (v / max) * (h - 16);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2; ctx.stroke();
  ctx.lineTo(w - 4, h); ctx.lineTo(4, h); ctx.closePath();
  ctx.fillStyle = 'rgba(52,211,153,.14)'; ctx.fill();
}

/* ---------- Playground ---------- */
function renderModelChips() {
  $('#modelChips').innerHTML = Object.entries(PROVIDERS).map(([id, p]) =>
    `<button class="chip ${id === state.provider ? 'chip-active' : ''}" data-provider="${id}">${p.icon} ${p.label}</button>`).join('');
  $$('#modelChips .chip').forEach((chip) => chip.addEventListener('click', () => {
    state.provider = chip.dataset.provider; saveState();
    renderModelChips(); refreshModelInfo();
  }));
}
function refreshModelInfo() {
  const cfg = providerCfg();
  $('#miName').textContent = cfg.label;
  $('#miProvider').textContent = cfg.label;
  $('#miModel').textContent = cfg.model;
  $('#miEndpoint').textContent = cfg.endpoint.replace(/^https?:\/\//, '');
  const hasKey = !!cfg.apiKey || cfg.endpoint.includes('localhost');
  $('#miStatus').textContent = hasKey ? '● Key saved' : '● No API key yet';
  $('#miStatus').style.color = hasKey ? '' : '#f59e0b';
  $('#welcomeTitle').textContent = `Hello! I'm ${cfg.label}.`;
}
function addMsg(text, cls) {
  const div = document.createElement('div');
  div.className = 'msg ' + cls;
  div.textContent = text;
  $('#chatMessages').appendChild(div);
  div.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return div;
}
async function sendChat(text) {
  const prompt = (text ?? $('#chatInput').value).trim();
  if (!prompt) return;
  $('#chatInput').value = '';
  const cfg = providerCfg();
  addMsg(prompt, 'msg-user');
  if (!cfg.apiKey && !cfg.endpoint.includes('localhost')) {
    addMsg(`⚠ ${cfg.label}-er API key deya nai. DeepSeek Harness / Settings screen-e key bosao, tarpor chat cholbe. (Ollama/Llama local hole key lage na.)`, 'msg-error');
    return;
  }
  const messages = [];
  if (state.systemPrompt) messages.push({ role: 'system', content: state.systemPrompt });
  messages.push(...chatHistory, { role: 'user', content: prompt });
  const bubble = addMsg('…', 'msg-ai');
  let reply = '';
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: cfg.endpoint, apiKey: cfg.apiKey, model: cfg.model, messages }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server error ${res.status}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        const data = t.slice(5).trim();
        if (data === '[DONE]') continue;
        try {
          const json = JSON.parse(data);
          const delta = json.choices?.[0]?.delta?.content || '';
          if (delta) { reply += delta; bubble.textContent = reply; }
          if (json.usage?.total_tokens) {
            state.usage.push({ t: Date.now(), tokens: json.usage.total_tokens });
          }
        } catch { /* partial SSE line */ }
      }
    }
    if (!reply) bubble.textContent = '(empty reply from provider)';
    if (!state.usage.length || state.usage[state.usage.length - 1].t < Date.now() - 5000) {
      // No usage reported by provider — estimate from text length, labelled local estimate.
      state.usage.push({ t: Date.now(), tokens: Math.ceil((prompt.length + reply.length) / 4) });
    }
    chatHistory.push({ role: 'user', content: prompt }, { role: 'assistant', content: reply });
    saveState(); refreshDashboard();
  } catch (err) {
    bubble.className = 'msg msg-error';
    bubble.textContent = '⚠ ' + err.message;
  }
}
$('#chatSend').addEventListener('click', () => sendChat());
$('#chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });
$$('.suggest').forEach((b) => b.addEventListener('click', () => sendChat(b.textContent.trim())));
$$('.quick[data-quick]').forEach((b) => b.addEventListener('click', () => {
  $('#chatInput').value = b.dataset.quick; $('#chatInput').focus();
}));

/* ---------- DeepSeek Harness ---------- */
function refreshHarness() {
  const badge = $('#harnessBadge');
  badge.textContent = state.connected ? '● Connected' : '● Not connected';
  badge.classList.toggle('off', !state.connected);
  $('#harnessState').textContent = state.connected ? 'Connected Successfully!' : 'API key diye connect koro';
  $('#readyBanner').hidden = !state.connected;
  refreshDashboard(); refreshModelInfo();
}
function readHarnessForm() {
  return {
    endpoint: $('#dsEndpoint').value.trim() || PROVIDERS.deepseek.endpoint,
    apiKey: $('#dsKey').value.trim(),
    model: $('#dsModel').value,
  };
}
$('#dsKeyToggle').addEventListener('click', () => {
  const input = $('#dsKey');
  input.type = input.type === 'password' ? 'text' : 'password';
});
$('#dsTest').addEventListener('click', async () => {
  const { endpoint, apiKey } = readHarnessForm();
  $('#dsMsg').textContent = 'Testing connection…';
  try {
    const res = await fetch('/api/test-connection', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint, apiKey }),
    });
    const data = await res.json();
    if (data.ok) {
      state.connected = true; saveState(); refreshHarness();
      $('#dsMsg').textContent = '✔ Connected!' + (data.models?.length ? ` Models: ${data.models.slice(0, 6).join(', ')}` : '');
    } else {
      state.connected = false; saveState(); refreshHarness();
      $('#dsMsg').textContent = '⚠ ' + data.error;
    }
  } catch (err) {
    $('#dsMsg').textContent = '⚠ ' + err.message;
  }
});
$('#dsSave').addEventListener('click', () => {
  const { endpoint, apiKey, model } = readHarnessForm();
  state.endpoints.deepseek = endpoint;
  if (apiKey) state.keys.deepseek = apiKey;
  state.models.deepseek = model;
  state.provider = 'deepseek';
  saveState(); renderModelChips(); refreshHarness();
  $('#dsMsg').textContent = '✔ Configuration saved (ei browser-e). Ekhon Test chap diye verify koro.';
});

/* ---------- Agents ---------- */
function renderAgents() {
  $('#agentList').innerHTML = AGENTS.map((a) => `
    <div class="agent-card">
      <span class="agent-ico" style="background:${a.color}">${a.icon}</span>
      <span><b>${a.name}</b><small>${a.desc}</small></span>
      <span class="spacer"></span>
      <span class="${state.agentOn[a.id] ? 'badge-on' : 'badge-off'}">${state.agentOn[a.id] ? 'Active' : 'Inactive'}</span>
      <label class="toggle" title="On/Off"><input type="checkbox" data-agent-toggle="${a.id}" ${state.agentOn[a.id] ? 'checked' : ''}><span></span></label>
      <button class="run-btn" data-agent-run="${a.id}" title="Run in Playground">▶</button>
    </div>`).join('');
  $('#agentRuns').textContent = state.agentRuns;
  const active = AGENTS.filter((a) => state.agentOn[a.id]).length;
  $('#agentCount').textContent = `All Agents (${AGENTS.length}) · Active (${active})`;
  $$('[data-agent-toggle]').forEach((t) => t.addEventListener('change', () => {
    state.agentOn[t.dataset.agentToggle] = t.checked; saveState(); renderAgents();
  }));
  $$('[data-agent-run]').forEach((b) => b.addEventListener('click', () => {
    const agent = AGENTS.find((a) => a.id === b.dataset.agentRun);
    state.systemPrompt = agent.prompt;
    state.agentRuns += 1; saveState(); renderAgents();
    showScreen('playground');
    addMsg(`🤖 ${agent.name} active — ekhon ja likhba, agent sei role-e answer dibe.`, 'msg-ai');
    $('#chatInput').focus();
  }));
}

/* ---------- Code Studio ---------- */
const STUDIO_TEMPLATES = {
  javascript: { file: 'main.js', label: 'JavaScript', code: '// Hello, JH Code!\nconsole.log("Hello, JH Code!");\nconsole.log("Unlimited possibilities!");' },
  python: { file: 'main.py', label: 'Python', code: 'def hello_ai():\n    print("Hello, JH Code!")\n    print("Unlimited possibilities!")\n\nif __name__ == "__main__":\n    hello_ai()' },
  html: { file: 'index.html', label: 'HTML', code: '<h1>Hello, JH Code!</h1>\n<p>Unlimited possibilities!</p>' },
};
function refreshLineNumbers() {
  const lines = $('#studioCode').value.split('\n').length;
  $('#lineNumbers').textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
}
$('#studioCode').addEventListener('input', refreshLineNumbers);
$('#studioCode').addEventListener('keyup', () => {
  const ta = $('#studioCode');
  const before = ta.value.slice(0, ta.selectionStart);
  const ln = before.split('\n').length;
  const col = before.length - before.lastIndexOf('\n');
  $('#cursorPos').textContent = `Ln ${ln}, Col ${col}`;
});
$('#studioLang').addEventListener('change', () => {
  const t = STUDIO_TEMPLATES[$('#studioLang').value];
  $('#studioFile').textContent = t.file;
  $('#studioLangLabel').textContent = t.label;
  $('#studioCode').value = t.code;
  refreshLineNumbers();
});
$('#studioRun').addEventListener('click', () => {
  const lang = $('#studioLang').value;
  const code = $('#studioCode').value;
  const out = $('#studioOut');
  if (lang === 'javascript') {
    const logs = [];
    const fakeConsole = { log: (...a) => logs.push(a.map(String).join(' ')), error: (...a) => logs.push('ERROR: ' + a.map(String).join(' ')) };
    try {
      // Sandboxed-ish: code runs with only a fake console in scope, no DOM access passed in.
      new Function('console', '"use strict";\n' + code)(fakeConsole);
      out.textContent = '$ node main.js\n' + (logs.join('\n') || '(no output)') + '\n✔ Process completed successfully.';
    } catch (err) {
      out.textContent = '$ node main.js\n' + logs.join('\n') + '\n✖ ' + err.message;
    }
  } else if (lang === 'html') {
    const blob = new Blob([code], { type: 'text/html' });
    window.open(URL.createObjectURL(blob), '_blank');
    out.textContent = '$ open index.html\n✔ Preview notun tab-e khuleche.';
  } else {
    out.textContent = `$ python main.py\n⚠ Python browser-e run hoy na. Code ta save kore terminal-e chalao, ba CLI agent-ke bolo: jhcode`;
  }
});

/* ---------- Projects ---------- */
function renderProjects() {
  $('#projectList').innerHTML = state.projects.length
    ? state.projects.map((p, i) => `<li>📁 ${p}<span class="spacer"></span>
        <button class="btn-ghost" data-project-open="${i}">Playground-e kholo</button>
        <button class="btn-ghost" data-project-del="${i}">Delete</button></li>`).join('')
    : '<li class="muted">Ekhono kono project nai — upore name diye add koro.</li>';
  $$('[data-project-del]').forEach((b) => b.addEventListener('click', () => {
    state.projects.splice(Number(b.dataset.projectDel), 1); saveState(); renderProjects();
  }));
  $$('[data-project-open]').forEach((b) => b.addEventListener('click', () => {
    const name = state.projects[Number(b.dataset.projectOpen)];
    state.systemPrompt = `You are JH Code helping with the project "${name}". Give practical coding help for this project.`;
    showScreen('playground');
    addMsg(`📁 Project "${name}" open — ki banate chao bolo.`, 'msg-ai');
  }));
}
$('#projectAdd').addEventListener('click', () => {
  const name = $('#projectName').value.trim();
  if (!name) return;
  state.projects.push(name); $('#projectName').value = '';
  saveState(); renderProjects();
});

/* ---------- Settings ---------- */
function renderProviderSettings() {
  $('#providerSettings').innerHTML = Object.entries(PROVIDERS).map(([id, p]) => `
    <div class="provider-row">
      <b>${p.icon} ${p.label}</b>
      <label>API Key<input type="password" data-key="${id}" value="${state.keys[id] ? '••••••••' : ''}" placeholder="sk-…" autocomplete="off"></label>
      <label>Model<input type="text" data-model="${id}" value="${state.models[id] || p.model}"></label>
    </div>`).join('');
}
$('#settingsSave').addEventListener('click', () => {
  $$('[data-key]').forEach((input) => {
    const v = input.value.trim();
    if (v && v !== '••••••••') state.keys[input.dataset.key] = v;
  });
  $$('[data-model]').forEach((input) => { state.models[input.dataset.model] = input.value.trim(); });
  state.accent = $('#accentSelect').value;
  state.name = $('#nameInput').value.trim() || 'Jarif';
  document.body.dataset.accent = state.accent;
  saveState(); refreshDashboard(); refreshModelInfo(); renderProviderSettings();
  $('#settingsMsg').textContent = '✔ Settings saved.';
});

/* ---------- Init ---------- */
function init() {
  document.body.dataset.accent = state.accent;
  $('#accentSelect').value = state.accent;
  $('#nameInput').value = state.name;
  const ds = providerCfg('deepseek');
  $('#dsEndpoint').value = ds.endpoint;
  $('#dsModel').value = ['deepseek-chat', 'deepseek-reasoner'].includes(ds.model) ? ds.model : 'deepseek-chat';
  if (state.keys.deepseek) $('#dsKey').placeholder = '•••••••• (saved)';
  renderModelChips(); refreshModelInfo(); refreshHarness();
  renderAgents(); renderProjects(); renderProviderSettings();
  refreshLineNumbers(); drawChart();
}
init();
