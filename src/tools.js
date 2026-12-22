'use strict';
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const { resolveInProject, isBlocked } = require('./paths');
const { makeDiff } = require('./diff');

const READ_TOOLS = ['read_file', 'list_files', 'search_files'];
const WRITE_TOOLS = ['write_file', 'edit_file', 'run_command'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor', '__pycache__']);

const TOOL_DEFS = [
  { type: 'function', function: { name: 'read_file', description: 'Read a text file in the project', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } } },
  { type: 'function', function: { name: 'list_files', description: 'List files in the project (optional subdir)', parameters: { type: 'object', properties: { dir: { type: 'string' } } } } },
  { type: 'function', function: { name: 'search_files', description: 'Search file contents for a string', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } },
  { type: 'function', function: { name: 'write_file', description: 'Create or overwrite a file (user approval required)', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } } },
  { type: 'function', function: { name: 'edit_file', description: 'Replace exact text in a file (user approval required)', parameters: { type: 'object', properties: { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } }, required: ['path', 'old_text', 'new_text'] } } },
  { type: 'function', function: { name: 'run_command', description: 'Run a shell command in the project (user approval required)', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } } },
];

function toolsForMode(mode) {
  return TOOL_DEFS.filter((t) => mode === 'build' || READ_TOOLS.includes(t.function.name));
}

function walk(root, dir, out, cap) {
  if (out.length >= cap) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (out.length >= cap) return;
    const full = path.join(dir, e.name);
    const rel = path.relative(root, full);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(root, full, out, cap); }
    else if (e.isFile() && !isBlocked(rel)) out.push(rel);
  }
}

// approve(description) -> Promise<boolean>. Injected by CLI; tests inject their own.
async function executeTool(name, args, ctx) {
  const { root, mode, approve } = ctx;
  if (mode !== 'build' && WRITE_TOOLS.includes(name)) {
    return `ERROR: ${name} is not allowed in Plan mode (read-only). Ask the user to switch with /mode build.`;
  }
  try {
    switch (name) {
      case 'read_file': {
        const abs = resolveInProject(root, args.path);
        let text = fs.readFileSync(abs, 'utf8');
        if (text.length > 100000) text = text.slice(0, 100000) + '\n...[truncated]';
        return text;
      }
      case 'list_files': {
        const start = args.dir ? resolveInProject(root, args.dir) : root;
        const out = [];
        walk(root, start, out, 500);
        return out.length ? out.join('\n') : '(no files)';
      }
      case 'search_files': {
        if (!args.query) return 'ERROR: query is required';
        const files = [];
        walk(root, root, files, 2000);
        const hits = [];
        for (const rel of files) {
          let text;
          try { text = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { continue; }
          if (text.includes('\0')) continue;
          text.split('\n').forEach((line, i) => {
            if (hits.length < 100 && line.includes(args.query)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 200)}`);
          });
          if (hits.length >= 100) break;
        }
        return hits.length ? hits.join('\n') : '(no matches)';
      }
      case 'write_file': {
        const abs = resolveInProject(root, args.path);
        const old = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
        const preview = old ? makeDiff(old, args.content, args.path)
          : `New file ${args.path} (${String(args.content).split('\n').length} lines):\n` + String(args.content).split('\n').slice(0, 40).map((l) => '+ ' + l).join('\n');
        if (!(await approve(`Write file ${args.path}\n${preview}`))) return 'User rejected this write. Do not retry it.';
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, args.content);
        return `Wrote ${args.path}`;
      }
      case 'edit_file': {
        const abs = resolveInProject(root, args.path);
        const old = fs.readFileSync(abs, 'utf8');
        if (!old.includes(args.old_text)) return `ERROR: old_text not found in ${args.path}`;
        const updated = old.replace(args.old_text, args.new_text);
        if (!(await approve(`Edit file ${args.path}\n${makeDiff(old, updated, args.path)}`))) return 'User rejected this edit. Do not retry it.';
        fs.writeFileSync(abs, updated);
        return `Edited ${args.path}`;
      }
      case 'run_command': {
        if (!args.command) return 'ERROR: command is required';
        if (!(await approve(`Run command:\n$ ${args.command}`))) return 'User rejected this command. Do not retry it.';
        return await new Promise((resolve) => {
          exec(args.command, { cwd: root, timeout: 60000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
            let out = [stdout, stderr].filter(Boolean).join('\n').trim();
            if (out.length > 20000) out = out.slice(0, 20000) + '\n...[truncated]';
            resolve(`exit: ${err ? (err.code ?? 'error') : 0}\n${out || '(no output)'}`);
          });
        });
      }
      default:
        return `ERROR: unknown tool ${name}`;
    }
  } catch (err) {
    return `ERROR: ${err.message}`;
  }
}

function parseToolArgs(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return {}; }
}

module.exports = { TOOL_DEFS, READ_TOOLS, WRITE_TOOLS, toolsForMode, executeTool, parseToolArgs };
