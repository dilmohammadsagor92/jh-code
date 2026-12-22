'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./config');

function sessionFile(projectRoot) {
  const hash = crypto.createHash('sha256').update(path.resolve(projectRoot)).digest('hex').slice(0, 16);
  return path.join(dataDir(), 'sessions', hash + '.json');
}

function saveSession(projectRoot, messages) {
  const file = sessionFile(projectRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Never persist anything that looks like an API key.
  const clean = messages.filter((m) => m.role !== 'system');
  fs.writeFileSync(file, JSON.stringify({ project: path.resolve(projectRoot), savedAt: new Date().toISOString(), messages: clean }, null, 2));
  return file;
}

function loadSession(projectRoot) {
  try {
    const data = JSON.parse(fs.readFileSync(sessionFile(projectRoot), 'utf8'));
    return Array.isArray(data.messages) ? data.messages : null;
  } catch {
    return null;
  }
}

module.exports = { sessionFile, saveSession, loadSession };
