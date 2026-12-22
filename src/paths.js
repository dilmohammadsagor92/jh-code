'use strict';
const fs = require('fs');
const path = require('path');

// Files the agent must never read or write (secrets / credentials).
const BLOCKED_BASENAME = [
  /^\.env($|\.)/i,
  /\.pem$/i,
  /\.key$/i,
  /^id_(rsa|ed25519|ecdsa|dsa)/i,
  /^credentials/i,
  /secret/i,
  /^\.netrc$/i,
  /^\.npmrc$/i,
];

function isBlocked(relPath) {
  const parts = relPath.split(path.sep);
  if (parts.includes('.git')) return true;
  const base = parts[parts.length - 1];
  return BLOCKED_BASENAME.some((re) => re.test(base));
}

// Resolve a tool-supplied path inside the project root. Throws on escape
// (../, absolute paths outside root, symlink escape) or blocked files.
function resolveInProject(root, p) {
  if (!p || typeof p !== 'string') throw new Error('path is required');
  const abs = path.resolve(root, p);
  const rel = path.relative(root, abs);
  if (rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel)) {
    throw new Error(`path escapes project folder: ${p}`);
  }
  if (rel && isBlocked(rel)) throw new Error(`blocked file (secret/credential): ${p}`);
  // Symlink escape check on the deepest existing ancestor.
  let probe = abs;
  while (!fs.existsSync(probe) && probe !== root) probe = path.dirname(probe);
  const realRoot = fs.realpathSync(root);
  const realProbe = fs.realpathSync(probe);
  const realRel = path.relative(realRoot, realProbe);
  if (realRel.startsWith('..' + path.sep) || realRel === '..') {
    throw new Error(`path escapes project folder via symlink: ${p}`);
  }
  return abs;
}

module.exports = { isBlocked, resolveInProject };
