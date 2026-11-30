// Runs on Jordan's Mac. Asks the public server how many "Tell us" messages there are and, when
// there are new ones, puts ONE card in his Emerald Dream deck so a removal request is never left
// unread (PROTOCOLS 7 and 19). Only counts travel; the words stay on the server until he reads
// them with `npm run messages:live`.
//   npm run messages:check        (REZ_SSH, REZ_CARD_URL to point elsewhere; --dry prints, sends nothing)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The server's key is known on this Mac under its number, so the name is checked against that.
const SSH = (process.env.REZ_SSH || `-i ${path.join(os.homedir(), '.ssh/oracle_free')} -o HostKeyAlias=161.153.53.8 ubuntu@reztoration.greenfire.earth`).split(' ');
const CARD_URL = process.env.REZ_CARD_URL || 'http://localhost:8520/api/tool/app_needs_you';
const seenFile = path.join(root, 'data/signatures/messages-seen.json');
const dry = process.argv.includes('--dry');

let now;
try {
  const out = execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', ...SSH, 'sudo -u rez env REZ_SIGNATURES_DIR=/var/lib/reztoration/signatures node /opt/reztoration/scripts/messages.mjs summary'], { encoding: 'utf8', timeout: 60000 });
  now = JSON.parse(out.trim().split('\n').at(-1));
} catch (e) {
  console.error(`Could not read the server: ${String(e.message).split('\n')[0]}`);
  process.exit(2);
}
let seen = { count: 0, byKind: {} };
try { seen = JSON.parse(fs.readFileSync(seenFile, 'utf8')); } catch {}
const fresh = now.count - (seen.count || 0);
if (fresh <= 0) { console.log(`No new messages (${now.count} in all).`); process.exit(0); }
const more = (k) => (now.byKind[k] || 0) - (seen.byKind?.[k] || 0);
const parts = [];
if (more('remove') > 0) parts.push(`${more('remove')} ask for something to be taken down`);
if (more('wrong') > 0) parts.push(`${more('wrong')} say something is wrong`);
if (more('ask') > 0) parts.push(`${more('ask')} say what a nation asks for`);
const problem = `${fresh} new ${fresh === 1 ? 'message' : 'messages'} from the Tell us form on the public map${parts.length ? ` (${parts.join(', ')})` : ''}. A removal comes out first and is talked about after.`;
console.log(problem);
if (dry) process.exit(0);
const res = await fetch(CARD_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: 'Reztoration', problem, tried: 'Nothing is changed by itself. Ask Claude to "read the Reztoration messages" (npm run messages:live in the Reztoration folder).' }), signal: AbortSignal.timeout(10000) }).catch((e) => ({ ok: false, statusText: e.message }));
if (!res.ok) { console.error(`The card did not go through (${res.status || ''} ${res.statusText || ''}). Will try again next run.`); process.exit(3); }
fs.mkdirSync(path.dirname(seenFile), { recursive: true });
fs.writeFileSync(seenFile, JSON.stringify(now));
console.log('Card sent.');
