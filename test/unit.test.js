'use strict';
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, before } = require('node:test');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jhcode-unit-'));
process.env.JHCODE_CONFIG = path.join(tmp, 'config.json');
process.env.JHCODE_DATA_DIR = path.join(tmp, 'data');

const { PROVIDERS, loadConfig, saveConfig, resolveSettings, estimateCost } = require('../src/config');
const { resolveInProject, isBlocked } = require('../src/paths');
const { makeDiff } = require('../src/diff');
const { parseToolArgs, toolsForMode, executeTool } = require('../src/tools');
const { saveSession, loadSession } = require('../src/session');

const project = path.join(tmp, 'project');
before(() => {
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, 'hello.txt'), 'hello world\nsecond line\n');
  fs.writeFileSync(path.join(project, '.env'), 'SECRET=1\n');
});

test('config save/load roundtrip', () => {
  saveConfig({ provider: 'deepseek', providers: { deepseek: { model: 'deepseek-chat', apiKey: 'test-key' } } });
  const cfg = loadConfig();
  assert.equal(cfg.provider, 'deepseek');
  assert.equal(cfg.providers.deepseek.apiKey, 'test-key');
});

test('provider resolution: deepseek defaults + env key wins', () => {
  delete process.env.DEEPSEEK_API_KEY;
  let s = resolveSettings(loadConfig());
  assert.equal(s.baseUrl, 'https://api.deepseek.com');
  assert.equal(s.model, 'deepseek-chat');
  assert.equal(s.apiKey, 'test-key');
  process.env.DEEPSEEK_API_KEY = 'env-key';
  s = resolveSettings(loadConfig());
  assert.equal(s.apiKey, 'env-key');
  delete process.env.DEEPSEEK_API_KEY;
});

test('provider resolution: ollama needs no key, custom base url', () => {
  const s = resolveSettings({ provider: 'ollama', providers: {} });
  assert.equal(s.baseUrl, 'http://localhost:11434/v1');
  assert.equal(s.needsKey, false);
  const c = resolveSettings({ provider: 'custom', providers: { custom: { baseUrl: 'http://x/v1/', model: 'm1' } } });
  assert.equal(c.baseUrl, 'http://x/v1');
  assert.equal(c.model, 'm1');
  assert.equal(PROVIDERS.deepseek.models.includes('deepseek-reasoner'), true);
});

test('cost estimate', () => {
  const cost = estimateCost('deepseek', 'deepseek-chat', { prompt_tokens: 1e6, completion_tokens: 1e6 });
  assert.ok(Math.abs(cost - 1.37) < 0.001);
  assert.equal(estimateCost('ollama', 'qwen2.5-coder', { prompt_tokens: 10 }), null);
});

test('path safety: escape and secrets blocked', () => {
  assert.throws(() => resolveInProject(project, '../outside.txt'), /escapes/);
  assert.throws(() => resolveInProject(project, '/etc/passwd'), /escapes/);
  assert.throws(() => resolveInProject(project, '.env'), /blocked/);
  assert.throws(() => resolveInProject(project, 'key.pem'), /blocked/);
  assert.equal(isBlocked('.git/config'), true);
  assert.equal(resolveInProject(project, 'hello.txt'), path.join(project, 'hello.txt'));
  assert.equal(resolveInProject(project, 'sub/new.txt'), path.join(project, 'sub', 'new.txt'));
});

test('diff shows added/removed lines', () => {
  const d = makeDiff('a\nb\nc\n', 'a\nB\nc\n', 'f.txt');
  assert.ok(d.includes('- b'));
  assert.ok(d.includes('+ B'));
  assert.ok(d.includes('(+1 -1)'));
});

test('tool arg parsing tolerates bad JSON', () => {
  assert.deepEqual(parseToolArgs('{"path":"x"}'), { path: 'x' });
  assert.deepEqual(parseToolArgs('not json'), {});
  assert.deepEqual(parseToolArgs(''), {});
});

test('plan mode offers read-only tools and refuses writes', async () => {
  const names = toolsForMode('plan').map((t) => t.function.name);
  assert.deepEqual(names.sort(), ['list_files', 'read_file', 'search_files']);
  const result = await executeTool('write_file', { path: 'x.txt', content: 'hi' }, { root: project, mode: 'plan', approve: async () => true });
  assert.match(result, /Plan mode/);
  assert.equal(fs.existsSync(path.join(project, 'x.txt')), false);
});

test('read/search/list tools work, .env never listed or read', async () => {
  const ctx = { root: project, mode: 'build', approve: async () => true };
  assert.match(await executeTool('read_file', { path: 'hello.txt' }, ctx), /hello world/);
  assert.match(await executeTool('read_file', { path: '.env' }, ctx), /blocked/);
  const list = await executeTool('list_files', {}, ctx);
  assert.ok(list.includes('hello.txt') && !list.includes('.env'));
  assert.match(await executeTool('search_files', { query: 'second' }, ctx), /hello\.txt:2/);
});

test('approval rejection leaves file unchanged; approval applies edit', async () => {
  const reject = { root: project, mode: 'build', approve: async () => false };
  const r = await executeTool('edit_file', { path: 'hello.txt', old_text: 'hello', new_text: 'bye' }, reject);
  assert.match(r, /rejected/);
  assert.match(fs.readFileSync(path.join(project, 'hello.txt'), 'utf8'), /hello world/);
  const accept = { root: project, mode: 'build', approve: async () => true };
  assert.match(await executeTool('edit_file', { path: 'hello.txt', old_text: 'hello', new_text: 'bye' }, accept), /Edited/);
  assert.match(fs.readFileSync(path.join(project, 'hello.txt'), 'utf8'), /bye world/);
});

test('session save/load per project', () => {
  saveSession(project, [{ role: 'system', content: 's' }, { role: 'user', content: 'hi' }]);
  const loaded = loadSession(project);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].content, 'hi');
  assert.equal(loadSession(path.join(tmp, 'other')), null);
});
