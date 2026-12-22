'use strict';

// Small unified-style line diff (LCS). Capped so huge files stay fast.
function makeDiff(oldText, newText, label) {
  const a = String(oldText).split('\n');
  const b = String(newText).split('\n');
  const CAP = 1500;
  if (a.length > CAP || b.length > CAP) {
    return `--- ${label} (large file: ${a.length} -> ${b.length} lines, diff truncated)`;
  }
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [`--- ${label}`];
  let i = 0, j = 0, added = 0, removed = 0;
  const body = [];
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { body.push('  ' + a[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { body.push('- ' + a[i]); i++; removed++; }
    else { body.push('+ ' + b[j]); j++; added++; }
  }
  while (i < a.length) { body.push('- ' + a[i++]); removed++; }
  while (j < b.length) { body.push('+ ' + b[j++]); added++; }
  out.push(`+++ ${label} (+${added} -${removed})`);
  // Show changed lines with 2 lines of context; collapse long unchanged runs.
  const keep = new Set();
  body.forEach((line, idx) => {
    if (line[0] !== ' ') for (let k = Math.max(0, idx - 2); k <= Math.min(body.length - 1, idx + 2); k++) keep.add(k);
  });
  let skipping = false;
  body.forEach((line, idx) => {
    if (keep.has(idx)) { out.push(line); skipping = false; }
    else if (!skipping) { out.push('  ...'); skipping = true; }
  });
  return out.join('\n');
}

module.exports = { makeDiff };
