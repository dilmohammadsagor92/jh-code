'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

// Built-in providers. All speak the OpenAI-compatible chat-completions API.
// pricePerMillion: rough USD estimate for display only (input/output), may drift.
const PROVIDERS = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    envKey: 'DEEPSEEK_API_KEY',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    defaultModel: 'deepseek-chat',
    pricePerMillion: { 'deepseek-chat': [0.27, 1.1], 'deepseek-reasoner': [0.55, 2.19] },
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    envKey: 'OPENROUTER_API_KEY',
    models: ['deepseek/deepseek-chat'],
    defaultModel: 'deepseek/deepseek-chat',
    pricePerMillion: {},
  },
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    envKey: 'GROQ_API_KEY',
    models: ['llama-3.3-70b-versatile'],
    defaultModel: 'llama-3.3-70b-versatile',
    pricePerMillion: {},
  },
  ollama: {
    label: 'Ollama (local, free)',
    baseUrl: 'http://localhost:11434/v1',
    envKey: null, // no key needed
    models: ['qwen2.5-coder'],
    defaultModel: 'qwen2.5-coder',
    pricePerMillion: {},
  },
  custom: {
    label: 'Custom (any OpenAI-compatible URL)',
    baseUrl: '',
    envKey: 'JHCODE_API_KEY',
    models: [],
    defaultModel: '',
    pricePerMillion: {},
  },
};

function configPath() {
  if (process.env.JHCODE_CONFIG) return process.env.JHCODE_CONFIG;
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'jh-code', 'config.json');
}

function dataDir() {
  if (process.env.JHCODE_DATA_DIR) return process.env.JHCODE_DATA_DIR;
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'jh-code');
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return null;
  }
}

function saveConfig(cfg) {
  const p = configPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  return p;
}

// Resolve effective {provider, baseUrl, model, apiKey} from config + env.
// Env vars always win over the config file. Keys are never logged anywhere.
function resolveSettings(cfg) {
  cfg = cfg || {};
  const providerName = process.env.JHCODE_PROVIDER || cfg.provider || 'deepseek';
  const provider = PROVIDERS[providerName] || PROVIDERS.custom;
  const saved = (cfg.providers && cfg.providers[providerName]) || {};
  const baseUrl = (process.env.JHCODE_BASE_URL || saved.baseUrl || provider.baseUrl || '').replace(/\/+$/, '');
  const model = process.env.JHCODE_MODEL || saved.model || provider.defaultModel;
  let apiKey = saved.apiKey || '';
  if (provider.envKey && process.env[provider.envKey]) apiKey = process.env[provider.envKey];
  if (process.env.JHCODE_API_KEY) apiKey = process.env.JHCODE_API_KEY;
  return { providerName, provider, baseUrl, model, apiKey, needsKey: !!provider.envKey };
}

function estimateCost(providerName, model, usage) {
  if (!usage) return null;
  const table = (PROVIDERS[providerName] || {}).pricePerMillion || {};
  const price = table[model];
  if (!price) return null;
  const inTok = usage.prompt_tokens || 0;
  const outTok = usage.completion_tokens || 0;
  return (inTok * price[0] + outTok * price[1]) / 1e6;
}

module.exports = { PROVIDERS, configPath, dataDir, loadConfig, saveConfig, resolveSettings, estimateCost };
