// Reztoration: the map of the United States drawn by Indigenous nations.
// node server.mjs  (port 8600, tests use 8602)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Library } from './lib/library.mjs';
import { TreatyStore } from './lib/treaty-store.mjs';
import { Today } from './lib/today.mjs';
import { Places, STATES } from './lib/places.mjs';
import { RateLimit, visitorIp } from './lib/ratelimit.mjs';
import { MakeRight } from './lib/make-right.mjs';
import { Signatures } from './lib/signatures.mjs';
import { Messages } from './lib/messages.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8600);
const started = new Date().toISOString();
// Public hosting (deploy/): REZ_API_PER_MIN caps API requests per visitor per minute (0 = no cap, the
// default on this machine), and REZ_BEHIND_PROXY=1 trusts Caddy's X-Forwarded-For for the visitor's address.
const limit = new RateLimit(Number(process.env.REZ_API_PER_MIN || 0));
const behindProxy = !!process.env.REZ_BEHIND_PROXY;
const lib = new Library(root);
const treaties = new TreatyStore(root, lib);
const today = new Today(root, lib);
const places = new Places(root, lib, treaties, today);
const makeRight = new MakeRight(root);
// Signatures live outside the code (deploy keeps them in /var/lib/reztoration); never in git.
const signatures = new Signatures(process.env.REZ_SIGNATURES_DIR || path.join(root, 'data/signatures'), { perHour: Number(process.env.REZ_SIGNS_PER_HOUR || 20) });
// What people tell us through the page sits beside the signatures; nothing in it is ever served.
const messages = new Messages(process.env.REZ_SIGNATURES_DIR || path.join(root, 'data/signatures'), { perHour: Number(process.env.REZ_MESSAGES_PER_HOUR || 5) });
const MAX_BODY = 8192;
function readJson(req) {
  return new Promise((resolve) => {
    let size = 0; const chunks = [];
    // Too large: answer at once and let the rest drain, so the client still gets its 413.
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { chunks.length = 0; resolve({ tooBig: true }); } else chunks.push(c); });
    req.on('end', () => { if (size > MAX_BODY) return; try { resolve({ body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); } catch { resolve({ bad: true }); } });
    req.on('error', () => resolve({ bad: true }));
  });
}
// Signing is only for a treaty with a documented wrong (or a nation's documented account).
const signable = (id) => { const t = treaties.treaty(id); return t && t.canSign && !t.sameEventAs ? t : null; };
const oops = { hour: 0, n: 0 };
async function handlePost(req, res, p) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'send JSON' });
  const { body, tooBig, bad } = await readJson(req);
  if (tooBig) return send(res, 413, { error: 'too large' });
  if (bad || !body || typeof body !== 'object') return send(res, 400, { error: 'not JSON' });
  if (p === '/api/sign') {
    if (!signable(String(body.treaty || ''))) return send(res, 404, { error: 'This treaty is not open for signatures.' });
    const r = signatures.sign(body, visitorIp(req, behindProxy));
    return r.ok ? send(res, 200, { ...r, ...signatures.publicFor(body.treaty) }) : send(res, r.status, { error: r.error });
  }
  if (p === '/api/unsign') {
    const r = signatures.remove(body.id, body.token);
    return r.ok ? send(res, 200, r) : send(res, r.status, { error: r.error });
  }
  if (p === '/api/oops') {
    // How far the page got on a visitor's device (see public/boot.js). Kept to the server log only,
    // without the visitor's IP; capped so a flood cannot fill the disk.
    const hour = Math.floor(Date.now() / 3600e3);
    if (oops.hour !== hour) { oops.hour = hour; oops.n = 0; }
    if (++oops.n > 3000) return send(res, 204, '');
    const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, n);
    const line = { stage: clean(body.stage, 30), msg: clean(body.msg, 600), ua: clean(body.ua, 300), w: Number(body.w) || 0, h: Number(body.h) || 0, dpr: Number(body.dpr) || 0, at: clean(body.at, 60) };
    console.log('[client] ' + JSON.stringify(line));
    return send(res, 204, '');
  }
  if (p === '/api/tell') {
    const r = messages.send(body, visitorIp(req, behindProxy));
    return r.ok ? send(res, 200, { ok: true }) : send(res, r.status, { error: r.error });
  }
  return send(res, 404, { error: 'unknown api' });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const STATIC = [
  ['/vendor/three/', path.join(root, 'node_modules/three/')],
  ['/', path.join(root, 'public/')],
];

// A malformed %-sequence in a path is the client's mistake: 400, not a 500 with a stack trace.
class BadRequest extends Error {}
const dec = (x) => { try { return decodeURIComponent(x); } catch { throw new BadRequest('malformed address'); } };

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function serveStatic(req, res, pathname) {
  for (const [prefix, dir] of STATIC) {
    if (!pathname.startsWith(prefix)) continue;
    let rel = dec(pathname.slice(prefix.length)) || 'index.html';
    // No outlines in this copy (they are never shipped without Native Land's permission): an empty map layer, not a 404.
    if (rel === 'data/territories.json' && (process.env.REZ_NO_HOMELANDS || !fs.existsSync(path.join(dir, rel)))) return send(res, 200, []);
    const file = path.normalize(path.join(dir, rel));
    if (!file.startsWith(dir)) return send(res, 403, { error: 'forbidden' });
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      return fs.createReadStream(file).pipe(res);
    }
  }
  send(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p.startsWith('/api/') && !limit.allow(visitorIp(req, behindProxy))) {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '60' });
    return res.end(JSON.stringify({ error: 'too many requests; try again in a minute' }));
  }
  if (req.method === 'POST') {
    if (!p.startsWith('/api/')) return send(res, 405, { error: 'not allowed' });
    return handlePost(req, res, p).catch((e) => { console.error(e); send(res, 500, { error: 'server error' }); });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'not allowed' });
  try {
    // Identity without disclosure: no folder path or process number. A test or launcher that must know
    // the server is its own starts it with REZ_INSTANCE=<random> and looks for that token here.
    if (p === '/api/whoami') return send(res, 200, { app: 'reztoration', started, ...(process.env.REZ_INSTANCE ? { instance: process.env.REZ_INSTANCE } : {}) });
    if (p === '/api/stats') return send(res, 200, lib.stats());
    if (p === '/api/search') {
      // One box for everything: homelands, nations today, lands, treaties, businesses, towns, then library items.
      const q = url.searchParams.get('q') || '';
      const found = lib.searchPlaces(q);
      return send(res, 200, {
        q,
        homelands: found.filter((x) => x.type === 'territory').slice(0, 8),
        nations: found.filter((x) => x.type === 'nation').slice(0, 6),
        lands: found.filter((x) => x.type === 'land').slice(0, 5),
        treaties: treaties.search(q, 6),
        businesses: today.search(q, 5),
        towns: places.find(q).slice(0, 4),
        items: lib.searchItems(q, 8),
      });
    }
    if (p === '/api/where') {
      const sp = url.searchParams;
      const lon = Number(sp.get('lon')), lat = Number(sp.get('lat'));
      if (sp.has('lon')) {
        if (!(Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) return send(res, 400, { error: 'lon must be -180 to 180 and lat -90 to 90' });
        const out = places.at([lon, lat]);
        return out ? send(res, 200, out) : send(res, 404, { error: 'outside the map' });
      }
      return send(res, 200, { matches: places.find(sp.get('q') || ''), gazetteer: places.hasGazetteer() });
    }
    if (p === '/api/states') return send(res, 200, STATES);
    if (p === '/api/browse') {
      const sp = url.searchParams;
      const opts = { offset: Math.max(0, Number(sp.get('offset')) || 0), limit: Math.min(120, Number(sp.get('limit')) || 48), q: sp.get('q') || '' };
      return send(res, 200, sp.get('group') === 'plants' ? lib.browsePlants({ ...opts, use: sp.get('use') || '' }) : lib.browse(sp.get('group') || '', opts));
    }
    const one = (out, what) => (out ? send(res, 200, out) : send(res, 404, { error: `unknown ${what}` }));
    if (p === '/api/treaties') return send(res, 200, treaties.summary());
    if (p === '/api/broken') { const b = treaties.broken(); const n = signatures.counts(); for (const c of b.cards) c.signatures = n[c.id] || 0; return send(res, 200, b); }
    if (p === '/api/signatures') return send(res, 200, signatures.counts());
    if (p.startsWith('/api/signatures/')) return send(res, 200, signatures.publicFor(dec(p.slice(16))));
    if (p.startsWith('/api/treaty/')) {
      const t = treaties.treaty(dec(p.slice(12)));
      if (!t) return send(res, 404, { error: 'unknown treaty' });
      if (t.canSign) {
        const primary = t.sameEventAs ? treaties.treaty(t.sameEventAs.id) : t;
        t.signFor = primary.id;
        t.makeRight = makeRight.forTreaty(primary.presentDayTribes, [primary.id, ...primary.alsoRecordedAs.map((x) => x.id)]);
        t.signatures = signatures.publicFor(primary.id);
      }
      return send(res, 200, t);
    }
    if (p.startsWith('/api/cession/')) return one(treaties.cession(dec(p.slice(13))), 'cession');
    if (p === '/api/today') return send(res, 200, today.map());
    if (p === '/api/businesses') {
      const sp = url.searchParams;
      return send(res, 200, today.list({ category: sp.get('category') || '', q: sp.get('q') || '', state: sp.get('state') || '', offset: Math.max(0, Number(sp.get('offset')) || 0), limit: Math.min(120, Number(sp.get('limit')) || 60) }));
    }
    if (p.startsWith('/api/business/')) return one(today.business(dec(p.slice(14))), 'business');
    if (p.startsWith('/api/nation/')) return one(today.nation(dec(p.slice(12)), treaties), 'nation');
    const tr = p.match(/^\/api\/territory\/([^/]+)\/treaties$/);
    if (tr) return one(treaties.forTerritory(dec(tr[1])), 'territory');
    const sub = p.match(/^\/api\/territory\/([^/]+)\/(items|plants)$/);
    if (sub) {
      const id = dec(sub[1]);
      const sp = url.searchParams;
      const opts = { offset: Math.max(0, Number(sp.get('offset')) || 0), limit: Math.min(120, Number(sp.get('limit')) || 48), q: sp.get('q') || '' };
      const out = sub[2] === 'items' ? lib.items(id, sp.get('group') || '', opts) : lib.plants(id, { ...opts, use: sp.get('use') || '' });
      return out ? send(res, 200, out) : send(res, 404, { error: 'unknown territory' });
    }
    if (p.startsWith('/api/territory/')) {
      const out = lib.territory(dec(p.slice('/api/territory/'.length)));
      return out ? send(res, 200, out) : send(res, 404, { error: 'unknown territory' });
    }
    if (p.startsWith('/api/land/')) {
      const out = lib.land(dec(p.slice('/api/land/'.length)));
      return out ? send(res, 200, out) : send(res, 404, { error: 'unknown land' });
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'unknown api' });
    serveStatic(req, res, p);
  } catch (e) {
    if (e instanceof BadRequest) return send(res, 400, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'server error' });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`Port ${PORT} is taken by something else. Not starting.`); process.exit(3); }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Reztoration on http://localhost:${PORT}`);
  // Build the slow indexes now, so the first person to open a nation or search is not the one who waits.
  setTimeout(() => { try { const t = Date.now(); today.map(); treaties.summary(); treaties.forNationNames([], null); lib.search('warm'); console.log(`warm in ${Date.now() - t} ms`); } catch (e) { console.error('warm-up failed', e); } }, 50);
});
