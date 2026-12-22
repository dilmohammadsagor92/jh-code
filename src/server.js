'use strict';
// JH Code web GUI server — zero dependencies, localhost only.
// Serves web/ and proxies chat requests to the user's chosen AI provider.
// API keys arrive per-request from the browser, are forwarded once, and are
// never logged or stored server-side.
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB_DIR = path.join(__dirname, '..', 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 2 * 1024 * 1024) { reject(new Error('Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Only http(s) provider endpoints; blocks file://, gopher etc. Localhost
// providers (Ollama) are allowed — this server itself is localhost-only.
function validEndpoint(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch { return false; }
}

function joinUrl(base, suffix) {
  return base.replace(/\/+$/, '') + suffix;
}

async function handleChat(req, res) {
  let payload;
  try { payload = JSON.parse(await readBody(req)); }
  catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
  const { endpoint, apiKey, model, messages } = payload || {};
  if (!endpoint || !validEndpoint(endpoint)) return sendJson(res, 400, { error: 'Missing or invalid provider endpoint.' });
  if (!model || !Array.isArray(messages) || !messages.length) return sendJson(res, 400, { error: 'Missing model or messages.' });

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  let upstream;
  try {
    upstream = await fetch(joinUrl(endpoint, '/chat/completions'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, messages, stream: true }),
    });
  } catch (err) {
    return sendJson(res, 502, { error: `Could not reach provider: ${err.message}` });
  }
  if (!upstream.ok) {
    const text = await upstream.text().catch(() => '');
    return sendJson(res, upstream.status, { error: `Provider error ${upstream.status}: ${text.slice(0, 400)}` });
  }
  res.writeHead(200, {
    'Content-Type': upstream.headers.get('content-type') || 'text/event-stream',
    'Cache-Control': 'no-cache',
  });
  // Stream passthrough (SSE from OpenAI-compatible providers).
  const reader = upstream.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
  } catch { /* client or provider disconnected */ }
  res.end();
}

async function handleTestConnection(req, res) {
  let payload;
  try { payload = JSON.parse(await readBody(req)); }
  catch { return sendJson(res, 400, { ok: false, error: 'Invalid JSON body.' }); }
  const { endpoint, apiKey } = payload || {};
  if (!endpoint || !validEndpoint(endpoint)) return sendJson(res, 400, { ok: false, error: 'Missing or invalid endpoint.' });
  const headers = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  try {
    const upstream = await fetch(joinUrl(endpoint, '/models'), { headers });
    if (upstream.ok) {
      const data = await upstream.json().catch(() => ({}));
      const models = Array.isArray(data.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
      return sendJson(res, 200, { ok: true, models });
    }
    const text = await upstream.text().catch(() => '');
    return sendJson(res, 200, { ok: false, error: `Provider returned ${upstream.status}: ${text.slice(0, 300)}` });
  } catch (err) {
    return sendJson(res, 200, { ok: false, error: `Could not reach provider: ${err.message}` });
  }
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.resolve(WEB_DIR, rel);
  if (!file.startsWith(WEB_DIR + path.sep) && file !== WEB_DIR) {
    res.writeHead(403); return res.end('Forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === '/api/chat') return await handleChat(req, res);
      if (req.method === 'POST' && req.url === '/api/test-connection') return await handleTestConnection(req, res);
      if (req.method === 'GET') return serveStatic(req, res);
      res.writeHead(405); res.end('Method not allowed');
    } catch (err) {
      if (!res.headersSent) sendJson(res, 500, { error: err.message });
      else res.end();
    }
  });
}

function startServer(port = 4173) {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

module.exports = { createServer, startServer, validEndpoint };
