// The signature lists, for offering a treaty's list to its nations (PROTOCOLS 18).
//   node scripts/signatures.mjs counts
//   node scripts/signatures.mjs nation <treaty-id>     CSV of names and towns, no emails: what the nation is offered
//   node scripts/signatures.mjs updates [treaty-id]    emails of people who asked for updates (for Jordan only)
// On the server: sudo -u rez REZ_SIGNATURES_DIR=/var/lib/reztoration/signatures node /opt/reztoration/scripts/signatures.mjs counts
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Signatures } from '../lib/signatures.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const s = new Signatures(process.env.REZ_SIGNATURES_DIR || path.join(root, 'data/signatures'));
const [cmd, arg] = process.argv.slice(2);
const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
if (cmd === 'counts') {
  const c = Object.entries(s.counts()).sort((a, b) => b[1] - a[1]);
  for (const [t, n] of c) console.log(`${String(n).padStart(6)}  ${t}`);
  console.log(`${c.reduce((a, [, n]) => a + n, 0)} signatures on ${c.length} treaties`);
} else if (cmd === 'nation' && arg) {
  console.log('name,town,state,date');
  for (const r of s.forNation(arg)) console.log([r.name, r.town, r.state, r.date].map(csv).join(','));
} else if (cmd === 'updates') {
  console.log('email,name,treaty');
  for (const r of s.updatesList(arg || null)) console.log([r.email, r.name, r.treaty].map(csv).join(','));
} else {
  console.log('usage: counts | nation <treaty-id> | updates [treaty-id]');
  process.exit(1);
}
