'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createServer, validEndpoint } = require('../src/server');

let gui, guiPort, mock, mockPort, lastAuth;
const SECRET = 'sk-test-' + 'secret-' + '12345'; // built dynamically so leak-scan stays meaningful

before(async () => {
  // Local mock OpenAI-compatible provider.
  mock = http.createServer((req, res) => {
    lastAuth = req.headers.authorization || null;
    if (req.url === '/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }));
    }
    if (req.url === '/chat/completions') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const parsed = JSON.parse(body);
        assert.strictEqual(parsed.model, 'deepseek-chat');
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n');
        res.write('data: {"choices":[{"delta":{"content":"Jarif!"}}],"usage":{"total_tokens":42}}\n\n');
        res.end('data: [DONE]\n\n');
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mockPort = mock.address().port;
  gui = createServer();
  await new Promise((r) => gui.listen(0, '127.0.0.1', r));
  guiPort = gui.address().port;
});
after(() => { gui.close(); mock.close(); });

const base = () => `http://127.0.0.1:${guiPort}`;

test('server serves GUI index with all screens', async () => {
  const res = await fetch(base() + '/');
  assert.strictEqual(res.status, 200);
  const html = await res.text();
  for (const s of ['JH Code', 'Dashboard', 'AI Playground', 'DeepSeek Harness', 'AI Agents',
    'Code Studio', 'Workflows', 'Projects', 'Extensions', 'Settings', 'About',
    'Unlimited AI Access', 'Start Exploring']) {
    assert.ok(html.includes(s), `missing UI string: ${s}`);
  }
  assert.ok(!html.includes('OpenCode AI'), 'must use JH Code branding');
});

test('server serves app.js/style.css and blocks path escape', async () => {
  assert.strictEqual((await fetch(base() + '/app.js')).status, 200);
  assert.strictEqual((await fetch(base() + '/style.css')).status, 200);
  const esc = await fetch(base() + '/..%2fpackage.json');
  assert.ok([403, 404].includes(esc.status));
});

test('/api/chat proxies to mock provider and streams SSE back', async () => {
  const res = await fetch(base() + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: `http://127.0.0.1:${mockPort}`, apiKey: SECRET,
      model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }],
    }),
  });
  assert.strictEqual(res.status, 200);
  const text = await res.text();
  assert.ok(text.includes('Hello '));
  assert.ok(text.includes('Jarif!'));
  assert.ok(text.includes('[DONE]'));
  assert.strictEqual(lastAuth, `Bearer ${SECRET}`);
});

test('/api/chat rejects bad input', async () => {
  const res = await fetch(base() + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: 'file:///etc/passwd', model: 'x', messages: [{ role: 'user', content: 'hi' }] }),
  });
  assert.strictEqual(res.status, 400);
});

test('/api/test-connection success and failure paths', async () => {
  const ok = await (await fetch(base() + '/api/test-connection', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: `http://127.0.0.1:${mockPort}`, apiKey: SECRET }),
  })).json();
  assert.strictEqual(ok.ok, true);
  assert.deepStrictEqual(ok.models, ['deepseek-chat', 'deepseek-reasoner']);

  const bad = await (await fetch(base() + '/api/test-connection', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: 'http://127.0.0.1:9', apiKey: SECRET }),
  })).json();
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.error);
});

test('api key never written to project files', () => {
  const root = path.join(__dirname, '..');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '.git' || e.name === 'node_modules') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
  for (const file of walk(root)) {
    assert.ok(!fs.readFileSync(file, 'utf8').includes(SECRET), `secret leaked into ${file}`);
  }
});

test('validEndpoint only allows http(s)', () => {
  assert.ok(validEndpoint('https://api.deepseek.com'));
  assert.ok(validEndpoint('http://localhost:11434/v1'));
  assert.ok(!validEndpoint('file:///etc/passwd'));
  assert.ok(!validEndpoint('not a url'));
});
