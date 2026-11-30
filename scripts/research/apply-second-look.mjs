// The second look (PROTOCOLS 20): good items that the first review dropped come back.
//   node scripts/research/apply-second-look.mjs <folder>
// <folder>/refile-N/{items.jsonl,decisions.tsv}: "<i>\tTO\t<label>" puts the item under that
//   nation (data/research/media-refile.json) and shows it again; DROP leaves it out.
// <folder>/unsure-N/{items.jsonl,decisions.tsv}: "<i>\tKEEP\t<evidence>" shows it again.
// <folder>/labels.json: label -> territory ids. A folder counts only when every item has one line.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEEDS_REVIEW, NOT_NATIONS } from '../../lib/review.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = process.argv[2];
if (!dir) { console.error('usage: apply-second-look.mjs <folder>'); process.exit(1); }
const reviewFile = path.join(root, 'data/research/media-review.json');
const refileFile = path.join(root, 'data/research/media-refile.json');
const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'));
const approved = new Set(review.approved); const rejected = review.rejected;
let refile = { items: {} };
try { refile = JSON.parse(fs.readFileSync(refileFile, 'utf8')); } catch {}
const labels = JSON.parse(fs.readFileSync(path.join(dir, 'labels.json'), 'utf8'));
const show = (it) => { delete rejected[it.url]; if (NEEDS_REVIEW.has(it.src)) approved.add(it.url); };

for (const d of fs.readdirSync(dir).filter((d) => /^(refile|unsure)-\d+$/.test(d)).sort()) {
  const items = fs.readFileSync(path.join(dir, d, 'items.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  let lines;
  try { lines = fs.readFileSync(path.join(dir, d, 'decisions.tsv'), 'utf8').split('\n').filter((l) => l.trim()); } catch { console.log(`${d}: no decisions yet`); continue; }
  const dec = new Map(); let bad = 0;
  for (const l of lines) { const [i, verb, rest] = l.split('\t'); const k = Number(i); if (!(k >= 1 && k <= items.length) || !['TO', 'DROP', 'KEEP'].includes(verb)) { bad++; continue; } if (dec.has(k) && dec.get(k).verb !== verb) bad++; dec.set(k, { verb, rest: (rest || '').trim() }); }
  if (bad || dec.size !== items.length) { console.log(`${d}: NOT COMPLETE (${dec.size} of ${items.length}, ${bad} bad lines), skipped`); continue; }
  let back = 0, out = 0, unknown = 0;
  for (const [k, v] of dec) {
    const it = items[k - 1];
    if (v.verb === 'KEEP' && d.startsWith('unsure')) { show(it); back++; }
    else if (v.verb === 'TO' && d.startsWith('refile')) {
      if (!Object.hasOwn(labels, v.rest) || NOT_NATIONS.has(v.rest)) { unknown++; continue; }
      refile.items[it.url] = { nation: v.rest, territories: labels[v.rest] };
      show(it); back++;
    } else out++;
  }
  console.log(`${d}: ${back} brought back, ${out} stay out${unknown ? `, ${unknown} named a label that does not exist (left out)` : ''}`);
}
fs.writeFileSync(reviewFile, JSON.stringify({ ...review, approved: [...approved].sort(), rejected: Object.fromEntries(Object.entries(rejected).sort(([a], [b]) => a.localeCompare(b))) }, null, 1) + '\n');
fs.writeFileSync(refileFile, JSON.stringify({ note: 'PROTOCOLS 20. Good items that were filed under the wrong nation, and the nation a reviewer found they belong to. Written by scripts/research/apply-second-look.mjs.', items: Object.fromEntries(Object.entries(refile.items).sort(([a], [b]) => a.localeCompare(b))) }, null, 1) + '\n');
console.log(`approved ${approved.size}, struck out ${Object.keys(rejected).length}, refiled ${Object.keys(refile.items).length}`);
