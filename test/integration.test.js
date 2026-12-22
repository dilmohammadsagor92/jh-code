'use strict';
// Integration test: local mock OpenAI-compatible server, scripted tool flow.
// No real API key, no external network.
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { test, before, after } = require('node:test');

const BIN = path.join(__dirname, '..', 'bin', 'jhcode.js');
let server;
let baseUrl;

function sse(res, chunks) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}
function toolChunk(id, name, args) {
  return { choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] };
}
function textChunk(text) {
  return { choices: [{ delta: { content: text } }] };
}
const usageChunk = { choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } };

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const { messages } = JSON.parse(body);
      const toolResults = messages.filter((m) => m.role === 'tool');
      const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
      if (lastUser.includes('plan-write')) {
        // Model tries to write even in plan mode; agent must refuse.
        if (!toolResults.length) return sse(res, [toolChunk('c1', 'write_file', { path: 'plan.txt', content: 'nope' }), usageChunk]);
        return sse(res, [textChunk('Plan mode blocked the write, as expected.'), usageChunk]);
      }
      if (!toolResults.length) return sse(res, [toolChunk('c1', 'read_file', { path: 'note.txt' }), usageChunk]);
      if (toolResults.length === 1) return sse(res, [toolChunk('c2', 'edit_file', { path: 'note.txt', old_text: 'old', new_text: 'new' }), usageChunk]);
      return sse(res, [textChunk('Done: note.txt updated.'), usageChunk]);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
});
after(() => server.close());

function runCli({ input, project }) {
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jhcode-it-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({
    provider: 'custom',
    providers: { custom: { baseUrl, model: 'mock-model', apiKey: 'mock-key' } },
  }));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN], {
      cwd: project,
      env: { ...process.env, JHCODE_CONFIG: configFile, JHCODE_DATA_DIR: path.join(cfgDir, 'data') },
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(input);
  });
}

function makeProject() {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'jhcode-it-proj-'));
  fs.writeFileSync(path.join(project, 'note.txt'), 'old content\n');
  return project;
}

test('full flow: read -> edit with approval -> file changed, usage shown', async () => {
  const project = makeProject();
  const { code, out } = await runCli({ project, input: 'update note.txt\ny\n/exit\n' });
  assert.equal(code, 0, out);
  assert.equal(fs.readFileSync(path.join(project, 'note.txt'), 'utf8'), 'new content\n');
  assert.match(out, /Done: note\.txt updated/);
  assert.match(out, /tokens: 120/);
  assert.match(out, /Approve\?/);
});

test('approval rejection leaves file unchanged', async () => {
  const project = makeProject();
  const { code, out } = await runCli({ project, input: 'update note.txt\nn\n/exit\n' });
  assert.equal(code, 0, out);
  assert.equal(fs.readFileSync(path.join(project, 'note.txt'), 'utf8'), 'old content\n');
});

test('plan mode refuses write tool', async () => {
  const project = makeProject();
  const { code, out } = await runCli({ project, input: '/mode plan\nplan-write please\n/exit\n' });
  assert.equal(code, 0, out);
  assert.equal(fs.existsSync(path.join(project, 'plan.txt')), false);
  assert.match(out, /Plan mode blocked/);
});

test('--help and --version', async () => {
  const help = await new Promise((resolve) => {
    const c = spawn(process.execPath, [BIN, '--help']);
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', (code) => resolve({ code, out }));
  });
  assert.equal(help.code, 0);
  assert.match(help.out, /JH Code/);
  const ver = await new Promise((resolve) => {
    const c = spawn(process.execPath, [BIN, '--version']);
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', (code) => resolve({ code, out: out.trim() }));
  });
  assert.equal(ver.out, '1.0.0');
});
