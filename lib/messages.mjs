// "Tell us" (PROTOCOLS 7 and 19): the way a nation or a visitor says a thing is wrong, should not
// be shown, or is what a nation asks for. One append-only file of lines beside the signatures,
// outside the code and never in git. Nothing written here is ever shown on the page or sent out
// through the API; only scripts/messages.mjs reads it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const line = (s, max) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
// The message itself keeps its line breaks.
const text = (s, max) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const HOUR = 3600_000;

// What a message is about. "remove" and "wrong" are the two PROTOCOLS 7 promises.
export const KINDS = { wrong: 'Something here is wrong', remove: 'Something should not be shown', ask: 'What my nation asks for', other: 'Something else' };

export class Messages {
  constructor(dir, { perHour = 5, now = () => Date.now() } = {}) {
    this.dir = dir;
    this.file = path.join(dir, 'messages.jsonl');
    this.perHour = perHour;
    this.now = now;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const saltFile = path.join(dir, 'salt');
    if (!fs.existsSync(saltFile)) fs.writeFileSync(saltFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    this.salt = fs.readFileSync(saltFile, 'utf8').trim();
    this.recent = new Map(); // ipHash -> [times]
  }

  #hash(s) { return crypto.createHmac('sha256', this.salt).update(String(s)).digest('hex').slice(0, 32); }

  // input: { kind, message, nation, name, email, about, website (honeypot), elapsed }
  // Returns { ok, id } or { error, status }.
  send(input, ip) {
    const b = input && typeof input === 'object' ? input : {};
    if (line(b.website, 200)) return { error: 'Not accepted.', status: 400 };
    if (!(Number(b.elapsed) >= 2500)) return { error: 'That was very fast. Please take a moment and try again.', status: 400 };
    const kind = Object.hasOwn(KINDS, b.kind) ? b.kind : null;
    if (!kind) return { error: 'Please choose what this is about.', status: 400 };
    const message = text(b.message, 2000);
    if (message.length < 10 || !/\p{L}/u.test(message)) return { error: 'Please write a few words about it.', status: 400 };
    const email = line(b.email, 120).toLowerCase();
    if (email && !EMAIL.test(email)) return { error: 'That email does not look right. You can also leave it empty.', status: 400 };
    const ipHash = this.#hash(`ip:${ip}`);
    const t = this.now();
    const mine = (this.recent.get(ipHash) || []).filter((x) => t - x < HOUR);
    if (mine.length >= this.perHour) return { error: 'Too many messages from this connection in the last hour. Please try later.', status: 429 };
    const rec = {
      id: crypto.randomBytes(6).toString('base64url'), at: new Date(t).toISOString(), kind, message,
      nation: line(b.nation, 120) || null, name: line(b.name, 80) || null, email: email || null,
      about: line(b.about, 200) || null, ipHash,
    };
    fs.appendFileSync(this.file, JSON.stringify(rec) + '\n', { mode: 0o600 });
    mine.push(t);
    this.recent.set(ipHash, mine);
    if (this.recent.size > 20000) for (const [k, v] of this.recent) if (!v.some((x) => t - x < HOUR)) this.recent.delete(k);
    return { ok: true, id: rec.id };
  }

  // Every message, oldest first. Only Jordan's own scripts call this.
  all() {
    let raw = '';
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch { return []; }
    const out = [];
    for (const l of raw.split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch { /* a torn last line: skip it */ } }
    return out;
  }
}
