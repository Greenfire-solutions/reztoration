// Signatures for the restoration of a broken treaty (PROTOCOLS 18).
// One append-only file of lines: a "sign" line per signature, a "remove" line when someone takes
// theirs back. Emails and full names never leave the server through the API; the page shows a
// first name, a last initial and a town. The list for a treaty is offered to that nation, and only
// names and towns go with it (scripts/signatures.mjs).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const clean = (s, max) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const HOUR = 3600_000;
// When a treaty's list reaches this many names it is sent to the government (PROTOCOLS 18).
export const GOAL = 1000;

export class Signatures {
  constructor(dir, { perHour = 20, now = () => Date.now() } = {}) {
    this.dir = dir;
    this.file = path.join(dir, 'signatures.jsonl');
    this.perHour = perHour;
    this.now = now;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const saltFile = path.join(dir, 'salt');
    if (!fs.existsSync(saltFile)) fs.writeFileSync(saltFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    this.salt = fs.readFileSync(saltFile, 'utf8').trim();
    this.byId = new Map();
    this.byTreaty = new Map(); // treaty -> [rec] in signing order
    this.keys = new Set(); // treaty|email:... and treaty|dev:...
    this.recent = new Map(); // ipHash -> [times]
    this.#load();
  }

  #hash(s) { return crypto.createHmac('sha256', this.salt).update(String(s)).digest('hex').slice(0, 32); }

  #keysOf(r) { return [r.emailHash && `${r.treaty}|email:${r.emailHash}`, r.deviceHash && `${r.treaty}|dev:${r.deviceHash}`].filter(Boolean); }

  #apply(r) {
    if (r.op === 'sign') {
      if (this.byId.has(r.id)) return;
      this.byId.set(r.id, r);
      if (!this.byTreaty.has(r.treaty)) this.byTreaty.set(r.treaty, []);
      this.byTreaty.get(r.treaty).push(r);
      for (const k of this.#keysOf(r)) this.keys.add(k);
    } else if (r.op === 'remove') {
      const s = this.byId.get(r.id);
      if (!s) return;
      this.byId.delete(r.id);
      const list = this.byTreaty.get(s.treaty) || [];
      const i = list.indexOf(s);
      if (i >= 0) list.splice(i, 1);
      for (const k of this.#keysOf(s)) this.keys.delete(k);
    }
  }

  #load() {
    let text = '';
    try { text = fs.readFileSync(this.file, 'utf8'); } catch { return; }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { this.#apply(JSON.parse(line)); } catch { /* a torn last line from a crash: skip it */ }
    }
  }

  #write(r) {
    fs.appendFileSync(this.file, JSON.stringify(r) + '\n', { mode: 0o600 });
    this.#apply(r);
  }

  // input: { treaty, name, town, state, email, updates, consent, device, website (honeypot), elapsed }
  // Returns { ok, id, token, count } or { error, status }.
  sign(input, ip) {
    const b = input && typeof input === 'object' ? input : {};
    if (clean(b.website, 200)) return { error: 'Not accepted.', status: 400 };
    if (!(Number(b.elapsed) >= 2500)) return { error: 'That was very fast. Please take a moment and try again.', status: 400 };
    const treaty = clean(b.treaty, 120);
    const name = clean(b.name, 80);
    const town = clean(b.town, 60);
    const state = clean(b.state, 40);
    const email = clean(b.email, 120).toLowerCase();
    if (!treaty) return { error: 'Which treaty?', status: 400 };
    if (name.length < 2 || !/\p{L}/u.test(name)) return { error: 'Please write your name.', status: 400 };
    if (!town || !/\p{L}/u.test(town)) return { error: 'Please write your town.', status: 400 };
    if (email && !EMAIL.test(email)) return { error: 'That email does not look right. You can also leave it empty.', status: 400 };
    if (b.consent !== true) return { error: 'Please tick the box to agree how your name is used.', status: 400 };
    const ipHash = this.#hash(`ip:${ip}`);
    const t = this.now();
    const mine = (this.recent.get(ipHash) || []).filter((x) => t - x < HOUR);
    if (mine.length >= this.perHour) return { error: 'Too many signatures from this connection in the last hour. Please try later.', status: 429 };
    const rec = {
      op: 'sign', id: crypto.randomBytes(9).toString('base64url'), at: new Date(t).toISOString(),
      treaty, name, town, state, email: email || null, updates: !!(email && b.updates === true),
      emailHash: email ? this.#hash(`email:${email}`) : null,
      deviceHash: clean(b.device, 64) ? this.#hash(`dev:${clean(b.device, 64)}`) : null,
      ipHash,
    };
    if (this.#keysOf(rec).some((k) => this.keys.has(k))) return { error: 'You have already signed for this treaty. Thank you.', status: 409 };
    const token = crypto.randomBytes(18).toString('base64url');
    rec.tokenHash = this.#hash(`token:${token}`);
    this.#write(rec);
    mine.push(t);
    this.recent.set(ipHash, mine);
    if (this.recent.size > 20000) for (const [k, v] of this.recent) if (!v.some((x) => t - x < HOUR)) this.recent.delete(k);
    return { ok: true, id: rec.id, token, count: this.count(treaty) };
  }

  remove(id, token) {
    const s = this.byId.get(clean(id, 40));
    if (!s || !token || s.tokenHash !== this.#hash(`token:${clean(token, 60)}`)) return { error: 'That signature was not found.', status: 404 };
    this.#write({ op: 'remove', id: s.id, at: new Date(this.now()).toISOString() });
    return { ok: true, count: this.count(s.treaty) };
  }

  count(treaty) { return (this.byTreaty.get(treaty) || []).length; }

  counts() {
    const out = {};
    for (const [t, list] of this.byTreaty) if (list.length) out[t] = list.length;
    return out;
  }

  // What the page may show: a first name, a last initial and a place. Newest first.
  publicFor(treaty, limit = 12) {
    const list = this.byTreaty.get(treaty) || [];
    return {
      count: list.length,
      goal: GOAL,
      recent: list.slice(-limit).reverse().map((r) => {
        const parts = r.name.split(' ');
        const shown = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
        return { name: shown, place: [r.town, r.state].filter(Boolean).join(', '), date: r.at.slice(0, 10) };
      }),
    };
  }

  // For offering a treaty's list to the nation: names and places only, never emails.
  forNation(treaty) {
    return (this.byTreaty.get(treaty) || []).map((r) => ({ name: r.name, town: r.town, state: r.state, date: r.at.slice(0, 10) }));
  }

  // People who asked for updates, for one treaty or all. Only Jordan's own scripts call this.
  updatesList(treaty = null) {
    const out = [];
    for (const r of this.byId.values()) if (r.updates && r.email && (!treaty || r.treaty === treaty)) out.push({ email: r.email, name: r.name, treaty: r.treaty });
    return out;
  }
}
