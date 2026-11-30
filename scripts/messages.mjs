// What people have told us through the page (PROTOCOLS 7 and 19).
//   node scripts/messages.mjs              every message, oldest first
//   node scripts/messages.mjs count        how many, by kind
//   node scripts/messages.mjs since 2026-12-01
//   npm run messages:live                  the same, read from the public server
//   npm run messages:check                 new ones on the public server put one card in the Emerald Dream deck
// "remove" and "wrong" come from PROTOCOLS 7: the thing comes out first and is discussed after.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Messages, KINDS } from '../lib/messages.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const m = new Messages(process.env.REZ_SIGNATURES_DIR || path.join(root, 'data/signatures'));
const [cmd, arg] = process.argv.slice(2);
let list = m.all();
if (cmd === 'count') {
  const n = {};
  for (const r of list) n[r.kind] = (n[r.kind] || 0) + 1;
  for (const k of Object.keys(KINDS)) console.log(`${String(n[k] || 0).padStart(5)}  ${KINDS[k]}`);
  console.log(`${list.length} messages`);
} else if (cmd === 'summary') {
  // For scripts/messages-check.mjs: numbers only, no words anyone wrote.
  const n = {};
  for (const r of list) n[r.kind] = (n[r.kind] || 0) + 1;
  console.log(JSON.stringify({ count: list.length, byKind: n, last: list.at(-1)?.at || null }));
} else if (!cmd || cmd === 'since') {
  if (cmd === 'since' && arg) list = list.filter((r) => r.at >= arg);
  if (!list.length) console.log('No messages.');
  for (const r of list) {
    console.log(`--- ${r.at.slice(0, 16).replace('T', ' ')}  ${KINDS[r.kind] || r.kind}  [${r.id}]`);
    if (r.about) console.log(`about: ${r.about}`);
    const from = [r.name, r.nation && `nation: ${r.nation}`, r.email].filter(Boolean).join(', ');
    console.log(`from: ${from || 'no name given'}`);
    console.log(r.message, '\n');
  }
} else {
  console.log('usage: [count | since <date>]');
  process.exit(1);
}
