'use strict';
const path = require('path');
const { PROVIDERS, loadConfig, saveConfig, configPath, resolveSettings } = require('./config');
const { runTurn } = require('./agent');
const { saveSession, loadSession } = require('./session');

const VERSION = require('../package.json').version;

const HELP = `JH Code v${VERSION} — free open-source AI coding agent (bring your own API key)

Usage:
  jhcode              Start interactive session in current folder
  jhcode --web        Start web GUI dashboard (http://127.0.0.1:4173)
  jhcode --resume     Resume last session for this folder
  jhcode --help       This help
  jhcode --version    Version

In-session commands:
  /help               Show commands
  /provider [name]    Show or switch provider (deepseek, openrouter, groq, ollama, custom)
  /model [name]       Show or switch model
  /mode [plan|build]  Plan = read-only, Build = edits with your approval
  /clear              Clear conversation
  /exit               Quit

Setup: first run asks for provider + API key (DeepSeek recommended).
Or set env: DEEPSEEK_API_KEY=... jhcode
Config: ${configPath()}`;

// Line reader that works for both terminal and piped stdin (no lost lines).
function makeReader(input) {
  const lines = [];
  const waiters = [];
  let buffer = '';
  let ended = false;
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).replace(/\r$/, '');
      buffer = buffer.slice(nl + 1);
      if (waiters.length) waiters.shift()(line); else lines.push(line);
    }
  });
  input.on('end', () => {
    ended = true;
    if (buffer) { if (waiters.length) waiters.shift()(buffer); else lines.push(buffer); buffer = ''; }
    while (waiters.length) waiters.shift()(null);
  });
  return {
    next() {
      if (lines.length) return Promise.resolve(lines.shift());
      if (ended) return Promise.resolve(null);
      return new Promise((resolve) => waiters.push(resolve));
    },
  };
}

async function firstRunSetup(ask, print) {
  print('Welcome to JH Code! First-time setup.');
  print('Providers: ' + Object.entries(PROVIDERS).map(([k, v]) => `${k} (${v.label})`).join(', '));
  let provider = (await ask('Provider [deepseek]: ')) || 'deepseek';
  provider = provider.trim().toLowerCase();
  if (!PROVIDERS[provider]) { print(`Unknown provider "${provider}", using deepseek.`); provider = 'deepseek'; }
  const entry = { model: PROVIDERS[provider].defaultModel };
  if (provider === 'custom') {
    entry.baseUrl = (await ask('Base URL (e.g. https://api.example.com/v1): ')).trim();
    entry.model = (await ask('Model name: ')).trim();
  }
  if (PROVIDERS[provider].envKey) {
    print(`Get a key from your provider dashboard. It is saved only in ${configPath()} (never shared).`);
    entry.apiKey = (await ask(`${PROVIDERS[provider].label} API key: `)).trim();
  }
  const cfg = { provider, providers: { [provider]: entry } };
  saveConfig(cfg);
  print('Saved. You can switch anytime with /provider and /model.\n');
  return cfg;
}

async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(HELP); return; }
  if (argv.includes('--version') || argv.includes('-v')) { console.log(VERSION); return; }
  if (argv.includes('--web')) {
    const { startServer } = require('./server');
    const portArg = argv.find((a) => a.startsWith('--port='));
    const port = portArg ? Number(portArg.split('=')[1]) : 4173;
    await startServer(port);
    console.log(`JH Code GUI running at http://127.0.0.1:${port}  (Ctrl+C to stop)`);
    return; // server keeps process alive
  }

  const root = process.cwd();
  const reader = makeReader(process.stdin);
  const print = (s = '') => process.stdout.write(s + '\n');
  const ask = async (prompt) => { process.stdout.write(prompt); const line = await reader.next(); return line === null ? '' : line; };

  let cfg = loadConfig();
  let settings = resolveSettings(cfg);
  if (!cfg && settings.needsKey && !settings.apiKey) {
    cfg = await firstRunSetup(ask, print);
    settings = resolveSettings(cfg);
  }
  if (!settings.baseUrl || !settings.model) {
    print('Missing base URL or model. Run setup again or set JHCODE_BASE_URL / JHCODE_MODEL.');
    process.exitCode = 1;
    return;
  }
  if (settings.needsKey && !settings.apiKey) {
    print(`No API key for ${settings.provider.label}. Set ${settings.provider.envKey} env var or delete ${configPath()} to re-run setup.`);
    process.exitCode = 1;
    return;
  }

  let mode = 'build';
  let messages = [];
  if (argv.includes('--resume')) {
    messages = loadSession(root) || [];
    print(messages.length ? `Resumed session (${messages.length} messages).` : 'No previous session for this folder.');
  } else if (loadSession(root)) {
    print('Tip: a previous session exists for this folder — restart with `jhcode --resume` to continue it.');
  }

  print(`JH Code v${VERSION} · provider: ${settings.providerName} · model: ${settings.model} · mode: ${mode}`);
  print(`project: ${path.resolve(root)} · /help for commands\n`);

  const approve = async (description) => {
    print('\n' + description);
    const answer = (await ask('Approve? [y/N] ')).trim().toLowerCase();
    return answer === 'y' || answer === 'yes';
  };

  for (;;) {
    const line = await ask('you › ');
    if (line === null) break;
    const input = line.trim();
    if (!input) continue;

    if (input.startsWith('/')) {
      const [cmd, ...rest] = input.slice(1).split(/\s+/);
      const arg = rest.join(' ').trim();
      if (cmd === 'exit' || cmd === 'quit') break;
      if (cmd === 'help') { print(HELP); continue; }
      if (cmd === 'clear') { messages = []; print('Conversation cleared.'); continue; }
      if (cmd === 'mode') {
        if (arg === 'plan' || arg === 'build') { mode = arg; print(`Mode: ${mode}`); }
        else print(`Mode: ${mode} (use /mode plan or /mode build)`);
        continue;
      }
      if (cmd === 'provider') {
        if (!arg) { print(`Provider: ${settings.providerName} (${settings.baseUrl})`); continue; }
        if (!PROVIDERS[arg]) { print(`Unknown provider. Options: ${Object.keys(PROVIDERS).join(', ')}`); continue; }
        cfg = cfg || { providers: {} };
        cfg.provider = arg;
        cfg.providers = cfg.providers || {};
        if (!cfg.providers[arg]) cfg.providers[arg] = { model: PROVIDERS[arg].defaultModel };
        if (PROVIDERS[arg].envKey && !cfg.providers[arg].apiKey && !process.env[PROVIDERS[arg].envKey]) {
          cfg.providers[arg].apiKey = (await ask(`${PROVIDERS[arg].label} API key: `)).trim();
        }
        if (arg === 'custom' && !cfg.providers.custom.baseUrl) {
          cfg.providers.custom.baseUrl = (await ask('Base URL: ')).trim();
          cfg.providers.custom.model = (await ask('Model name: ')).trim();
        }
        saveConfig(cfg);
        settings = resolveSettings(cfg);
        print(`Provider: ${settings.providerName} · model: ${settings.model}`);
        continue;
      }
      if (cmd === 'model') {
        if (!arg) { print(`Model: ${settings.model}`); continue; }
        cfg = cfg || { providers: {} };
        cfg.providers = cfg.providers || {};
        cfg.providers[settings.providerName] = { ...(cfg.providers[settings.providerName] || {}), model: arg };
        saveConfig(cfg);
        settings = resolveSettings(cfg);
        print(`Model: ${settings.model}`);
        continue;
      }
      print(`Unknown command /${cmd} — /help for list.`);
      continue;
    }

    messages.push({ role: 'user', content: input });
    process.stdout.write('jh › ');
    let usageLine = '';
    try {
      await runTurn({
        settings, root, mode, messages,
        io: {
          onToken: (t) => process.stdout.write(t),
          onTool: (name, args) => print(`\n[tool] ${name} ${JSON.stringify(args).slice(0, 160)}`),
          approve,
          onUsage: (usage, cost) => {
            const total = usage.total_tokens ?? ((usage.prompt_tokens || 0) + (usage.completion_tokens || 0));
            usageLine = `tokens: ${total}` + (cost !== null ? ` · est. cost: $${cost.toFixed(4)}` : '');
          },
        },
      });
      print('');
      if (usageLine) print(usageLine);
    } catch (err) {
      print(`\nError: ${err.message}`);
    }
    try { saveSession(root, messages); } catch { /* session save is best-effort */ }
  }
  print('Bye!');
}

module.exports = { main, HELP, VERSION };
