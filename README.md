# JH Code ⌨️

**Free, open-source AI coding agent for your terminal** — an OpenCode alternative with **no subscription and no usage cap in the software**. Bring your own API key: **DeepSeek** (recommended), OpenRouter, Groq, local **Ollama**, or any OpenAI-compatible endpoint.

> **Honest cost note:** JH Code itself is 100% free and unlimited. AI compute is billed by your provider — DeepSeek API is pay-per-token and very cheap, or run a local model with Ollama for completely free (offline) use. There is no way around provider pricing, and JH Code never bypasses provider limits or uses anyone else's keys.

## Features

- 💬 Interactive terminal agent in any project folder, streaming replies
- 🐋 **DeepSeek connect** (`deepseek-chat`, `deepseek-reasoner`) + OpenRouter / Groq / Ollama / custom URL
- 📁 Tools: read, list, search files (auto) · write/edit files and run commands (**only with your y/n approval**, diff preview first)
- 🧭 **Plan mode** (read-only) and **Build mode** — switch with `/mode`
- 🔒 Path safety: tools are confined to the project folder; `.env`/key/credential files are blocked
- 💾 Session history per project, resume with `jhcode --resume`
- 🪙 Token usage + estimated cost after each turn (when the API reports usage)
- 📜 Project `AGENTS.md` is auto-loaded as instructions
- 🪶 Zero dependencies — just Node.js ≥ 18

## Install

```bash
git clone https://github.com/dilmohammadsagor92/jh-code.git
cd jh-code
npm link          # makes the `jhcode` command available
jhcode --help
```

Or run without installing: `node bin/jhcode.js`

## Web GUI dashboard 🖥️

```bash
jhcode --web
# → JH Code GUI running at http://127.0.0.1:4173
```

Open the URL in your browser: dark professional dashboard with **Dashboard**
(usage chart), **AI Playground** (multi-model chat, streaming), **DeepSeek
Harness** (endpoint + API key + Test Connection), **AI Agents** (Research /
Content / Data / Automation presets), **Code Studio** (editor + run JavaScript
in-browser, HTML preview), **Projects** and **Settings**. Responsive — the
sidebar collapses on mobile.

- The GUI server binds **127.0.0.1 only** (your machine, not the internet).
- API keys are stored only in your browser's localStorage, sent per-request
  through the local server to your provider, and **never logged or saved
  server-side**.
- No external fonts/CDNs/images — works offline except the AI calls themselves.
- Screenshot tip: open each screen and capture at 1440×900 for GitHub/README use.

## DeepSeek setup (2 minutes)

1. Create an account at [platform.deepseek.com](https://platform.deepseek.com) and add a small balance.
2. Go to **API Keys** → **Create API key** → copy it.
3. Run `jhcode` in your project folder — first run asks for provider (press Enter for DeepSeek) and your key.
4. Start chatting: *"homepage-e ekta contact form add koro"* — it reads files, proposes edits with a diff, and waits for your approval.

Prefer env vars? `DEEPSEEK_API_KEY=sk-... jhcode` — env always overrides the config file.

### Banglish quick guide 🇧🇩

- Prothome DeepSeek-er website theke API key banao (platform.deepseek.com → API Keys).
- Project folder-e giye `jhcode` chalao, prothom bar key ta boshao — bass, setup sesh.
- Bangla/Banglish-ei bolte parba, code bujhe kaj korbe.
- File edit ba command chalanor age diff dekhiye tomar **y/n approval** nibe — approval chara kichu change hobe na.
- Software puropuri free, kono limit nai. Khali DeepSeek API-r khoroch tomar — khub sosta, use onujayi kate. PC-te Ollama thakle local model diye ekdom free-o cholbe.
- **API key karo sathe share korba na**, GitHub-eo tulba na.

## Providers

| Provider | Base URL | Key env var | Default model |
|---|---|---|---|
| DeepSeek | `https://api.deepseek.com` | `DEEPSEEK_API_KEY` | `deepseek-chat` |
| OpenRouter | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` | `deepseek/deepseek-chat` |
| Groq | `https://api.groq.com/openai/v1` | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |
| Ollama (local) | `http://localhost:11434/v1` | — none — | `qwen2.5-coder` |
| Custom | any OpenAI-compatible URL | `JHCODE_API_KEY` | your choice |

Switch in-session: `/provider groq`, `/model deepseek-reasoner`. Config lives in `~/.config/jh-code/config.json` (mode 600). Sessions in `~/.local/share/jh-code/sessions/`.

## Commands

```
/help               Show commands
/provider [name]    Show or switch provider
/model [name]       Show or switch model
/mode [plan|build]  Plan = read-only, Build = edits with approval
/clear              Clear conversation
/exit               Quit
```

## Security

- API keys are stored only in your local config (or env), never logged, never sent anywhere except your chosen provider.
- Write/command tools always need your approval. Plan mode cannot write at all.
- Tools cannot escape the project folder and cannot read `.env`, `*.pem`, `*.key`, credential or secret files.
- Review diffs before approving — you are the final gate.

## Development

```bash
npm test   # unit + integration tests (local mock API server, no real key needed)
```

## License

MIT — free to use, modify and share. Made by Jarif Hasan Sagor.
