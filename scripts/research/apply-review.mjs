// Turns reviewers' decisions into data/research/media-review.json (PROTOCOLS 20).
//   node scripts/research/apply-review.mjs <review-folder>
// The folder holds in/<batch>.urls.json (the urls, in order) and out/<batch>.tsv
// ("<i>\tA" or "<i>\tR\t<CODE>\t<why>"), plus optional out/*-reject.tsv ("<url>\t<CODE>\t<why>").
// A batch counts only when every item in it has exactly one decision. Batches are merged into
// what is already in the file, so it can be run again as more batches finish.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEEDS_REVIEW } from '../../lib/review.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = process.argv[2];
if (!dir) { console.error('usage: apply-review.mjs <review-folder>'); process.exit(1); }
const file = path.join(root, 'data/research/media-review.json');
let cur = { approved: [], rejected: {} };
try { cur = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
const approved = new Set(cur.approved || []);
const rejected = { ...(cur.rejected || {}) };

// which source each url came from, to know whether it needs approving or only striking out
const src = new Map();
const hdir = path.join(root, 'data/research/harvest');
for (const f of fs.readdirSync(hdir).filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json'))) for (const it of JSON.parse(fs.readFileSync(path.join(hdir, f), 'utf8'))) if (it.url && !src.has(it.url)) src.set(it.url, it.sourceId);
for (const it of JSON.parse(fs.readFileSync(path.join(root, 'data/research/archive-items.json'), 'utf8'))) if (it.url && !src.has(it.url)) src.set(it.url, it.sourceId);

const tally = {};
for (const f of fs.readdirSync(path.join(dir, 'in')).filter((f) => f.endsWith('.urls.json')).sort()) {
  const batch = f.replace('.urls.json', '');
  const urls = JSON.parse(fs.readFileSync(path.join(dir, 'in', f), 'utf8'));
  let lines;
  try { lines = fs.readFileSync(path.join(dir, 'out', `${batch}.tsv`), 'utf8').split('\n').filter((l) => l.trim()); } catch { console.log(`${batch}: no decisions yet`); continue; }
  const dec = new Map(); let bad = 0;
  for (const l of lines) { const [i, d, code] = l.split('\t'); const k = Number(i); if (!(k >= 1 && k <= urls.length) || (d !== 'A' && d !== 'R')) { bad++; continue; } if (dec.has(k) && dec.get(k).d !== d) bad++; dec.set(k, { d, code: code || 'UNSURE' }); }
  if (bad || dec.size !== urls.length) { console.log(`${batch}: NOT COMPLETE (${dec.size} of ${urls.length}, ${bad} bad lines), skipped`); continue; }
  let a = 0, r = 0;
  for (const [k, v] of dec) {
    const u = urls[k - 1];
    if (v.d === 'A') { a++; delete rejected[u]; if (NEEDS_REVIEW.has(src.get(u))) approved.add(u); }
    else { r++; approved.delete(u); if (!NEEDS_REVIEW.has(src.get(u))) rejected[u] = v.code; tally[v.code] = (tally[v.code] || 0) + 1; }
  }
  console.log(`${batch}: ${a} kept, ${r} left out`);
}
for (const f of fs.readdirSync(path.join(dir, 'out')).filter((f) => f.endsWith('-reject.tsv') && !f.startsWith('profiles'))) {
  let n = 0;
  for (const l of fs.readFileSync(path.join(dir, 'out', f), 'utf8').split('\n')) { const [u, code] = l.split('\t'); if (!u || !src.has(u)) continue; approved.delete(u); rejected[u] = code || 'OFF'; n++; tally[code] = (tally[code] || 0) + 1; }
  console.log(`${f}: ${n} struck out`);
}
const sorted = Object.fromEntries(Object.entries(rejected).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(file, JSON.stringify({ note: 'PROTOCOLS 20. approved: items from open, name-matched sources that a reviewer read and kept. rejected: items from curated sources struck out, with the reason code. Written by scripts/research/apply-review.mjs.', approved: [...approved].sort(), rejected: sorted }, null, 1) + '\n');
console.log(`approved ${approved.size}, struck out ${Object.keys(sorted).length}`, JSON.stringify(tally));
