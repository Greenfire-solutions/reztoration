// Builds what is sent when a treaty's list reaches 1,000 names (PROTOCOLS 18): a letter and the
// list of names and towns. Runs on Jordan's Mac; the names stay on the public server until now.
//   node scripts/packet.mjs <treaty-id>          writes data/signatures/packets/<id>/{letter.md,names.csv}
//   node scripts/packet.mjs <treaty-id> --any    the same below the goal (to look at a draft)
// Nothing is sent by this script. Jordan reads the letter and approves the sending.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = process.env.REZ_SITE || 'https://reztoration.greenfire.earth';
const SSH = (process.env.REZ_SSH || `-i ${path.join(os.homedir(), '.ssh/oracle_free')} -o HostKeyAlias=161.153.53.8 ubuntu@reztoration.greenfire.earth`).split(' ');
const id = process.argv[2];
const any = process.argv.includes('--any');
if (!id || id.startsWith('--')) { console.error('usage: packet.mjs <treaty-id> [--any]'); process.exit(1); }
if (!/^[\w.-]+$/.test(id)) { console.error('That does not look like a treaty id.'); process.exit(1); }
const gov = JSON.parse(fs.readFileSync(path.join(root, 'data/research/government-bodies.json'), 'utf8'));

const t = await (await fetch(`${SITE}/api/treaty/${encodeURIComponent(id)}`)).json();
if (!t || !t.canSign) { console.error('That treaty is not open for signatures.'); process.exit(1); }
const key = t.signFor || t.id;
const csv = process.env.REZ_NAMES_CSV
  ? fs.readFileSync(process.env.REZ_NAMES_CSV, 'utf8')
  : execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', ...SSH, `sudo -u rez env REZ_SIGNATURES_DIR=/var/lib/reztoration/signatures node /opt/reztoration/scripts/signatures.mjs nation ${key}`], { encoding: 'utf8', timeout: 120000 });
const count = Math.max(0, csv.trim().split('\n').length - 1);
if (count < gov.goal && !any) { console.error(`${count} of ${gov.goal} names so far. Not yet. (--any writes a draft anyway.)`); process.exit(2); }

const today = new Date().toISOString().slice(0, 10);
const nations = t.presentDayTribes || [];
const asks = [...(t.makeRight?.asks || []), ...(t.makeRight?.alsoAsked || [])];
const L = [];
L.push(`# ${count.toLocaleString()} people ask that this treaty be made right`, '');
L.push(`**${t.name || t.title || key}**`, '', `Date: ${today}`, '');
L.push('To:', ...gov.bodies.map((b) => `- ${b.name}`), '', 'Copy to:', ...(nations.length ? nations.map((n) => `- ${n}`) : ['- the nations tied to this treaty']), '');
L.push(`${count.toLocaleString()} people have signed their names to ask that the United States make this treaty right. Their names and towns are attached.`, '');
L.push('The people who signed speak for themselves. They do not speak for any nation, and this letter asks for nothing on a nation\'s behalf.', '');
if (t.plain) {
  L.push('## What was promised, and what happened', '');
  if (t.plain.promised) L.push(`**Promised.** ${t.plain.promised}`, '');
  if (t.plain.happened) L.push(`**What happened.** ${t.plain.happened}`, '');
  if (t.plain.today) L.push(`**Today.** ${t.plain.today}`, '');
}
L.push(`The full record, with every source, is at ${SITE}/#treaty/${encodeURIComponent(key)}`, '');
L.push('## What the nations have themselves asked for', '');
if (asks.length) for (const a of asks) L.push(`- ${a.ask} (${[a.who, a.date && !String(a.who || '').includes(String(a.date).slice(0, 4)) ? a.date : ''].filter(Boolean).join(', ')}) ${a.source?.url || ''}`);
else L.push('We have not found a public request from the nations tied to this treaty, so none is stated here. We ask that the United States go to them first.');
L.push('', '## What we ask', '', 'That the committees of Congress and the Department of the Interior meet with the nations named above, government to government, and act on what those nations ask for.', '');
L.push('Sent by Jordan Larsen for Reztoration, a free public record of broken treaties.', '');

const out = path.join(root, 'data/signatures/packets', key);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'letter.md'), L.join('\n'));
fs.writeFileSync(path.join(out, 'names.csv'), csv);
console.log(`${count} names. Wrote ${path.join(out, 'letter.md')} and names.csv`);
console.log('Send to:'); for (const b of gov.bodies) console.log(`  ${b.name}: ${b.contact}`);
console.log('Copy to:', nations.join('; ') || 'the nations tied to this treaty');
