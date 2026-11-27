// node scripts/research/check-asks.mjs [file-slug ...]   checks data/research/nation-asks/*.json
import fs from 'node:fs';
import { checkAsks } from '../../lib/asks.mjs';
const dir = 'data/research/nation-asks/';
const ids = new Set(JSON.parse(fs.readFileSync('data/research/treaties.json', 'utf8')).map((t) => t.id));
for (const f of fs.readdirSync('data/research/treaty-findings')) if (f.startsWith('extra-')) ids.add(f.slice(0, -5));
const want = process.argv.slice(2);
let bad = 0, asks = 0, files = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  if (want.length && !want.includes(f.slice(0, -5))) continue;
  files++;
  let j; try { j = JSON.parse(fs.readFileSync(dir + f, 'utf8')); } catch (e) { console.log(`${f}: not JSON (${e.message})`); bad++; continue; }
  const r = checkAsks(j, ids);
  asks += r.asks.length;
  if (r.problems.length) { bad++; console.log(`${f}:\n  ${r.problems.join('\n  ')}`); }
}
console.log(`${files} nation files, ${asks} asks that pass, ${bad} files with problems`);
process.exit(bad ? 1 : 0);
