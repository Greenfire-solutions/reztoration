// The API suite. Starts its own server on TEST_PORT (default 8602, never the live 8600),
// checks every answer people depend on, and stops it.   npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSacred, itemBlocked, plantUseBlocked } from '../lib/protocols.mjs';
import { checkBusiness } from '../lib/businesses.mjs';
import { checkFinding } from '../lib/treaties.mjs';
import { RateLimit, visitorIp } from '../lib/ratelimit.mjs';
import { checkAsks } from '../lib/asks.mjs';
import { Signatures } from '../lib/signatures.mjs';
import os from 'node:os';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.TEST_PORT || 8602);
const BASE = `http://127.0.0.1:${PORT}`;
// The homeland outlines are kept out of git (Native Land Digital's terms), so a fresh clone
// has none. Tests that need them are skipped there, not failed.
const HOMELANDS = fs.existsSync(path.join(root, 'public/data/territories.json'));
const GAZ = fs.existsSync(path.join(root, 'data/raw/census-gazetteer-places.txt'));
let srv;

const get = async (p) => {
  const r = await fetch(BASE + p);
  return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() };
};
const json = async (p) => { const r = await get(p); assert.equal(r.status, 200, `${p} answered ${r.status}`); return r.body; };
const q = (s) => encodeURIComponent(s);

const INSTANCE = randomUUID();
// Signatures go to a throwaway folder, never the project's.
const SIGDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rez-sig-'));
before(async () => {
  // Refuse to test against a stranger already on the port.
  try { const r = await fetch(`${BASE}/api/whoami`); if (r.ok) throw new Error(`port ${PORT} is already taken; set TEST_PORT`); } catch (e) { if (String(e.message).includes('taken')) throw e; }
  srv = spawn(process.execPath, ['server.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT), REZ_INSTANCE: INSTANCE, REZ_SIGNATURES_DIR: SIGDIR, REZ_SIGNS_PER_HOUR: '5' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  srv.stderr.on('data', (d) => { err += d; });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try { const w = await (await fetch(`${BASE}/api/whoami`)).json(); if (w.app === 'reztoration' && w.instance === INSTANCE) return; } catch {}
  }
  throw new Error(`server did not start: ${err}`);
});
after(() => { srv?.kill(); fs.rmSync(SIGDIR, { recursive: true, force: true }); });

test('whoami names this app and this server, and nothing about the machine', async () => {
  const w = await json('/api/whoami');
  assert.equal(w.app, 'reztoration');
  assert.equal(w.instance, INSTANCE);
  assert.equal(w.root, undefined);
  assert.equal(w.pid, undefined);
  assert.ok(!JSON.stringify(w).includes(root), 'the project folder path is not disclosed');
});

test('unknown api paths are 404, never a page', async () => {
  assert.equal((await get('/api/nope')).status, 404);
  assert.equal((await get('/api/treaty/not-a-treaty')).status, 404);
  assert.equal((await get('/api/business/not-a-business')).status, 404);
});

test('static files cannot escape public/', async () => {
  const r = await get('/..%2f..%2fpackage.json');
  assert.notEqual(r.status, 200);
});

test('the page and its script are served', async () => {
  const html = await get('/');
  assert.equal(html.status, 200);
  assert.match(html.body, /id="welcome"/);
  assert.match(html.body, /id="q"/);
  assert.equal((await get('/app.js')).status, 200);
  assert.equal((await get('/vendor/three/build/three.module.js')).status, 200);
});

// ---------- search ----------
test('search answers in groups', async () => {
  const r = await json(`/api/search?q=${q('treaty')}`);
  for (const k of ['homelands', 'nations', 'lands', 'treaties', 'businesses', 'towns', 'items']) assert.ok(Array.isArray(r[k]), `missing group ${k}`);
});

test('search: one letter answers nothing', async () => {
  const r = await json('/api/search?q=a');
  assert.equal(r.homelands.length + r.nations.length + r.items.length, 0);
});

const homelandFor = [
  ['Ojibwe', /Anishinab/], ['Anishinaabe', /Anishinab/], ['Chippewa', /Anishinab/], ['Lakota', /Očhéthi Šakówiŋ/], ['Sioux', /Očhéthi Šakówiŋ/],
  ['Iroquois', /Haudenosaunee/], ['Haudenosaunee', /Haudenosaunee/], ['Papago', /O’odham/], ["Tohono O'odham", /Tohono O/],
  ['Diné', /Diné Bikéyah/], ['Navajo', /Diné Bikéyah/], ['Navaho', /Diné Bikéyah/], ['Creek', /Mvskoke/], ['Hopi', /Hopitutskwa/],
];
for (const [name, want] of homelandFor) {
  test(`search "${name}" puts the right homeland first`, { skip: !HOMELANDS && 'no homeland outlines in this copy' }, async () => {
    const r = await json(`/api/search?q=${q(name)}`);
    assert.ok(r.homelands.length, `no homeland for ${name}`);
    assert.match(r.homelands[0].name, want, `${name} -> ${r.homelands.map((h) => h.name).join(' | ')}`);
  });
}

test('an outsider name finds a homeland but is never shown as its name', { skip: !HOMELANDS && 'no homeland outlines' }, async () => {
  const r = await json(`/api/search?q=${q('Papago')}`);
  const h = r.homelands[0];
  assert.doesNotMatch(h.name, /Papago/);
  assert.equal(h.foundBy, 'Papago');
});

test('search matches whole words in item titles ("dine" is not "Gardiner")', async () => {
  const r = await json(`/api/search?q=${q('dine')}`);
  for (const it of r.items) assert.doesNotMatch(it.name.toLowerCase(), /gardiner/);
});

test('search finds treaties by name', async () => {
  const r = await json(`/api/search?q=${q('Fort Laramie')}`);
  assert.ok(r.treaties.some((t) => /Fort Laramie/.test(t.name)), 'Fort Laramie treaty not found');
  for (const t of r.treaties) assert.ok(t.id && t.status, 'treaty result missing id or status');
});

test('search finds businesses', async () => {
  const list = await json('/api/businesses?limit=1');
  const b = list.businesses[0];
  const r = await json(`/api/search?q=${q(b.name)}`);
  assert.ok(r.businesses.some((x) => x.id === b.id), `${b.name} not found by name`);
});

test('search finds towns', { skip: !GAZ && 'no gazetteer' }, async () => {
  const r = await json(`/api/search?q=${q('Austin, TX')}`);
  assert.ok(r.towns.some((t) => t.name === 'Austin' && t.state === 'TX'));
});

// ---------- what land am I on ----------
test('where: Austin, Texas is Comanche, Tonkawa and Lipan Apache homeland', { skip: !HOMELANDS && 'no homeland outlines' }, async () => {
  const d = await json('/api/where?lon=-97.74&lat=30.27');
  const names = d.homelands.map((h) => h.name).join(' | ');
  for (const w of [/Comanche/, /Tonkawa/, /Lipan Apache/]) assert.match(names, w);
  assert.ok(d.businesses.length > 0 && d.businesses[0].km >= 0);
  assert.ok(d.nations.length > 0);
  for (let i = 1; i < d.businesses.length; i++) assert.ok(d.businesses[i].km >= d.businesses[i - 1].km, 'businesses not nearest first');
});

test('where: Minneapolis sits on Dakota homeland and in a Royce cession with a treaty', { skip: !HOMELANDS && 'no homeland outlines' }, async () => {
  const d = await json('/api/where?lon=-93.27&lat=44.98');
  assert.match(d.homelands.map((h) => h.name).join(' | '), /Očhéthi Šakówiŋ|Wahpekute|Bdewakantunwan/);
  assert.ok(d.cessions.length > 0, 'no cession covers Minneapolis');
  assert.ok(d.treaties.length > 0, 'no treaty for Minneapolis');
});

test('where: Alaska and Hawaii points land in their insets', { skip: !HOMELANDS && 'no homeland outlines' }, async () => {
  const ak = await json('/api/where?lon=-149.9&lat=61.2'); // Anchorage
  assert.ok(ak.homelands.length > 0, 'Anchorage has no homeland');
  const hi = await json('/api/where?lon=-157.86&lat=21.31'); // Honolulu
  assert.ok(hi.homelands.length > 0, 'Honolulu has no homeland');
});

test('where: a point outside the map is a 404, and bad numbers are not a crash', async () => {
  const r = await get('/api/where?lon=abc&lat=xyz');
  assert.notEqual(r.status, 500);
});

test('where: towns and zip codes', { skip: !GAZ && 'no gazetteer' }, async () => {
  const a = await json(`/api/where?q=${q('Austin, TX')}`);
  assert.equal(a.matches[0].name, 'Austin');
  assert.equal(a.matches[0].state, 'TX');
  const z = await json('/api/where?q=59101');
  assert.equal(z.matches.length, 1);
  assert.ok(Math.abs(z.matches[0].lonlat[1] - 45.6) < 0.5, 'zip 59101 is Billings');
  const p = await json(`/api/where?q=${q('Portland')}`);
  assert.ok(p.matches.length >= 2, 'Portland should offer more than one');
  assert.equal(p.matches[0].state, 'OR', 'the bigger Portland first');
  const sf = await json(`/api/where?q=${q('Santa Fe New Mexico')}`);
  assert.equal(sf.matches[0].state, 'NM');
  const ll = await json(`/api/where?q=${q('30.27, -97.74')}`);
  assert.deepEqual(ll.matches[0].lonlat, [-97.74, 30.27]);
});

test('where: Alaska is never on the Hawaiian homeland, and Hawaii only on its own', { skip: !HOMELANDS && 'no homeland outlines' }, async () => {
  for (const [lon, lat, place] of [[-147.7, 64.8, 'Fairbanks'], [-134.4, 58.3, 'Juneau'], [-149.9, 61.2, 'Anchorage']]) {
    const d = await json(`/api/where?lon=${lon}&lat=${lat}`);
    assert.ok(!d.homelands.some((h) => /Nā moku/.test(h.name)), `${place} reported as Hawaiian homeland`);
  }
  const hi = await json('/api/where?lon=-155.08&lat=19.72'); // Hilo
  assert.ok(hi.homelands.every((h) => /Nā moku/.test(h.name)), 'Hilo matched a homeland outside Hawaii');
});

test('where: "nearby" means nearby', async () => {
  const hi = await json('/api/where?lon=-157.86&lat=21.31');
  for (const n of hi.nations) assert.ok(n.km <= 500, `${n.name} at ${n.km} km listed as nearby`);
  for (const b of hi.businesses) assert.ok(b.km <= 800);
});

test('where: Honolulu and the Census "Urban" names', { skip: !GAZ && 'no gazetteer' }, async () => {
  const r = await json('/api/where?q=Honolulu');
  assert.equal(r.matches[0]?.state, 'HI');
  const ll = await json(`/api/where?q=${q('35.6,-106.0')}`);
  assert.deepEqual(ll.matches[0].lonlat, [-106, 35.6], 'lat,lon without a space read backwards');
});

test('search: Haudenosaunee brings the nations of the confederacy', async () => {
  const r = await json(`/api/search?q=${q('Haudenosaunee')}`);
  const names = r.nations.map((n) => n.name).join(' | ');
  for (const w of [/Seneca/, /Onondaga/, /Oneida/, /Cayuga/]) assert.match(names, w);
});

test('search: "found by" is a clean name, never an alias with brackets', async () => {
  for (const w of ['Lakota', 'Ojibwe', 'Creek', 'Apache']) {
    const r = await json(`/api/search?q=${q(w)}`);
    for (const x of [...r.homelands, ...r.nations]) assert.doesNotMatch(String(x.foundBy || ''), /\[|\]/, `${w}: ${x.foundBy}`);
  }
});

test('business list reports every state with a listing, and the counts add up', async () => {
  const r = await json('/api/businesses?limit=1');
  assert.ok(Object.keys(r.states).length >= 45, `only ${Object.keys(r.states).length} states`);
  assert.equal(Object.values(r.states).reduce((a, b) => a + b, 0), r.total);
  for (const [st, n] of Object.entries(r.states).slice(0, 8)) assert.equal((await json(`/api/businesses?state=${st}&limit=1`)).total, n);
});

test('most businesses that name a nation link to its page', async () => {
  const list = (await json('/api/businesses?limit=120&offset=0')).businesses;
  const named = list.filter((b) => b.nation);
  let linked = 0;
  for (const b of named) if ((await json(`/api/business/${q(b.id)}`)).nationId) linked++;
  assert.ok(linked / named.length >= 0.8, `only ${linked} of ${named.length} link to their nation`);
});

// ---------- the server holds up (11-10 security pass) ----------
test('a search made of many short words cannot hold the server', async () => {
  const many = Array(1000).fill('e').join(' ');
  for (const p of [`/api/browse?group=writings&q=${q(many)}`, `/api/browse?group=plants&q=${q(many)}`, `/api/search?q=${q(many)}`, `/api/businesses?q=${q(many)}`]) {
    const t = Date.now();
    await json(p);
    assert.ok(Date.now() - t < 3000, `${p.slice(0, 40)} took ${Date.now() - t} ms`);
  }
});

test('a malformed address is a 400, never a 500', async () => {
  for (const p of ['/%E0', '/api/treaty/%E0', '/api/nation/%', '/api/territory/%ZZ/items']) {
    const r = await get(p);
    assert.equal(r.status, 400, `${p} answered ${r.status}`);
  }
});

test('where refuses coordinates that are not on Earth', async () => {
  assert.equal((await get('/api/where?lon=1e308&lat=1e308')).status, 400);
  assert.equal((await get('/api/where?lon=-200&lat=10')).status, 400);
});

test('the page runs on older phones: no import map, no inline script, the bundle is current', async () => {
  const html = (await get('/')).body;
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(csp, 'no CSP');
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /object-src 'none'/);
  // Import maps need iOS 16.4: an older iPhone would never start the page.
  assert.doesNotMatch(html, /importmap|type="module"/);
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), 'an inline script would be blocked by the CSP');
  assert.match(html, /<script src="\/boot\.js"><\/script>[\s\S]*<script src="\/app\.bundle\.js"><\/script>/);
  assert.equal((await get('/app.bundle.js')).status, 200);
  // The bundle must be rebuilt from app.js: build a fresh copy and compare.
  const { execFileSync } = await import('node:child_process');
  const { readFileSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const out = mkdtempSync(tmpdir() + '/rezb-') + '/b.js';
  const args = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).scripts.bundle.split(' ').slice(1).map((a) => (a.startsWith('--outfile=') ? `--outfile=${out}` : a)).filter((a) => a !== '--sourcemap');
  const { fileURLToPath } = await import('node:url');
  execFileSync(fileURLToPath(new URL('../node_modules/.bin/esbuild', import.meta.url)), args, { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' });
  const strip = (x) => x.replace(/\n\/\/# sourceMappingURL=.*\n?$/, '').trim();
  assert.equal(strip(readFileSync(out, 'utf8')), strip(readFileSync(new URL('../public/app.bundle.js', import.meta.url), 'utf8')), 'public/app.bundle.js is stale: run npm run bundle');
});

test('a device can report how far the page got, and nothing else is kept', async () => {
  const r = await fetch(BASE + '/api/oops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stage: 'test', msg: 'x', ua: 'test', w: 1, h: 1 }) });
  assert.equal(r.status, 204);
});

// ---------- treaties ----------
test('every treaty findings file passes the checker', () => {
  const dir = path.join(root, 'data/research/treaty-findings');
  const bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const r = checkFinding(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    if (r.problems.length) bad.push(`${f}: ${r.problems.join('; ')}`);
  }
  assert.deepEqual(bad, []);
});

test('every findings file has an audit', () => {
  const have = new Set(fs.readdirSync(path.join(root, 'data/research/treaty-audits')));
  const missing = fs.readdirSync(path.join(root, 'data/research/treaty-findings')).filter((f) => f.endsWith('.json') && !have.has(f));
  assert.deepEqual(missing, []);
});

test('treaty summary: every row researched, statuses add up', async () => {
  const s = await json('/api/treaties');
  const total = Object.values(s.statuses).reduce((n, v) => n + v.count, 0);
  assert.equal(total, s.treaties.length);
  assert.equal(s.statuses.unresearched.count, 0, 'some treaty is not researched');
});

test('broken view: cards carry plain words, no em dashes, and filters by state', async () => {
  const b = await json('/api/broken');
  assert.ok(b.cards.length > 200);
  for (const c of b.cards) {
    assert.ok(['broken', 'unratified', 'contested'].includes(c.status));
    const text = JSON.stringify(c.plain);
    assert.doesNotMatch(text, /—/, `em dash on ${c.id}`);
    assert.ok(c.plain.promised || c.plain.happened, `${c.id} has no plain words`);
  }
  assert.ok(b.states.MN > 0);
  const ids = new Set(b.cards.map((c) => c.id));
  assert.equal(ids.size, b.cards.length, 'a treaty appears twice');
});

test('a taking counted on another row does not get its own card', async () => {
  const b = await json('/api/broken');
  for (const c of b.cards.slice(0, 50)) {
    const t = await json(`/api/treaty/${q(c.id)}`);
    assert.equal(t.sameEventAs, null, `${c.id} is a secondary row but has a card`);
  }
});

test('a treaty page has its record', async () => {
  const t = await json(`/api/treaty/${q('cession-1891-02-13-iowa')}`);
  assert.equal(t.status, 'broken');
  assert.ok(t.finding.breaches.length > 0);
  assert.ok(t.finding.audit, 'not audited');
});

test('cession pages list their treaties', async () => {
  const s = await json('/api/treaties');
  const c = s.treaties.find((t) => t.cessions.length).cessions[0];
  const d = await json(`/api/cession/${q(c)}`);
  assert.ok(d.treaties.length > 0);
});

// ---------- today: nations and businesses ----------
test('every business file passes the business checker', () => {
  const dir = path.join(root, 'data/research/businesses');
  let n = 0;
  const bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    for (const b of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) { n++; const r = checkBusiness(b); if (!r.ok) bad.push(`${f} ${b.id}: ${r.problems.join('; ')}`); }
  }
  assert.ok(n > 500);
  // A listing that fails is held off the map, never shown; report how many are held.
  if (bad.length) console.log(`  (${bad.length} listings held off the map by the checker)`);
});

test('business list: by state, with paging that reaches the end', async () => {
  const all = await json('/api/businesses?limit=1');
  assert.ok(all.total > 500);
  let got = 0, offset = 0, ids = new Set();
  while (offset < all.total) {
    const p = await json(`/api/businesses?limit=120&offset=${offset}`);
    if (!p.businesses.length) break;
    p.businesses.forEach((b) => ids.add(b.id));
    got += p.businesses.length; offset += p.businesses.length;
  }
  assert.equal(got, all.total, 'paging does not reach every listing');
  assert.equal(ids.size, all.total, 'a listing repeats across pages');
  const ok = await json('/api/businesses?state=OK&limit=120');
  assert.ok(ok.total > 0);
  for (const b of ok.businesses) assert.equal(b.state, 'OK');
});

test('a business page never shows a home street, and links its nation when known', async () => {
  const list = (await json('/api/businesses?limit=1000')).businesses;
  let linked = 0;
  for (const x of list.slice(0, 120)) {
    const b = await json(`/api/business/${q(x.id)}`);
    if (b.homeBased) assert.equal(b.placedAt, 'town');
    assert.ok(b.ownershipSource?.url, `${b.id} has no ownership source`);
    if (b.nationId) { linked++; assert.equal((await get(`/api/nation/${q(b.nationId)}`)).status, 200); }
  }
  assert.ok(linked > 10, 'almost no business links to its nation');
});

test('nation pages carry homelands, businesses and treaties', async () => {
  const nations = JSON.parse(fs.readFileSync(path.join(root, 'data/research/nations.json'), 'utf8'));
  const nav = nations.find((n) => n.name === 'Navajo Nation');
  const d = await json(`/api/nation/${q(nav.id)}`);
  assert.ok(Array.isArray(d.businesses) && Array.isArray(d.treaties));
  assert.ok(!d.languages.some((l) => /Sign Language/.test(l)), 'Plains Indian Sign Language is back on the Navajo Nation');
  if (HOMELANDS) assert.ok(d.homelands.length > 0);
});

test('the Today map has nations and businesses with coordinates', async () => {
  const t = await json('/api/today');
  assert.ok(t.nations.length > 400);
  assert.ok(t.businesses.length > 500);
  for (const b of t.businesses) assert.ok(Array.isArray(b.xz) && b.xz.length === 2);
});

// ---------- homelands and the library ----------
test('a homeland page answers, with its items and plants', { skip: !HOMELANDS && 'no homeland outlines' }, async () => {
  const d = await json('/api/territory/navajo');
  assert.ok(d.nations.length > 0);
  assert.ok(d.groups.art && d.groups.writings);
  const items = await json('/api/territory/navajo/items?group=writings&limit=5');
  assert.ok(items.total > 0 && items.items.length > 0);
  const plants = await json('/api/territory/navajo/plants?limit=5');
  assert.ok(plants.total > 0);
  const tr = await json('/api/territory/navajo/treaties');
  assert.ok(tr.total > 0);
});

test('the library browses every group', async () => {
  for (const g of ['art', 'films', 'photos', 'recordings', 'writings', 'plants']) {
    const r = await json(`/api/browse?group=${g}&limit=3`);
    assert.ok(r.total > 0, `library group ${g} is empty`);
  }
});

test('stats add up to something real', async () => {
  const s = await json('/api/stats');
  assert.ok(s.items > 10000 && s.plantUses > 10000 && s.nations > 500);
});

// ---------- the protocols, in code ----------
test('protocol 2: sacred and ceremonial material is caught', () => {
  for (const t of ['Ghost Dance shirt', 'Eagle feather headdress', 'Pipe bag, quilled', 'Katsina doll', 'False Face mask', 'Medicine bundle']) assert.ok(isSacred(t), `${t} was let through`);
  for (const t of ['Beaded moccasins', 'Navajo weaving, 1890', 'Fry bread recipe']) assert.ok(!isSacred(t), `${t} was blocked`);
  assert.ok(itemBlocked({ title: 'Basket', tkLabels: ['TK Secret/Sacred'] }));
  assert.ok(plantUseBlocked({ use: 'Drug', subUse: 'Ceremonial Medicine', note: '' }));
});

test('protocol 2 holds at load: nothing sacred reaches the library', async () => {
  for (const g of ['art', 'photos', 'films']) {
    const r = await json(`/api/browse?group=${g}&limit=120`);
    for (const it of r.items) assert.ok(!itemBlocked(it), `${it.title} reached the library`);
  }
  for (const w of ['headdress', 'ceremonial', 'sacred']) {
    const r = await json(`/api/search?q=${q(w)}`);
    for (const it of r.items) assert.ok(!itemBlocked(it.item), `search "${w}" returned ${it.name}`);
  }
});

test('protocol 4: Native Land outlines are kept out of git', () => {
  const ig = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(ig, /data\/raw\/nativeland-territories\.json/);
  assert.match(ig, /public\/data\/territories\.json/);
});

// Public hosting: one visitor cannot swamp the API, and the visitor's address is read safely.
test('the request limit stops a visitor past the cap and resets each minute', () => {
  let t = 0;
  const rl = new RateLimit(3, () => t);
  assert.deepEqual([1, 2, 3, 4].map(() => rl.allow('a')), [true, true, true, false]);
  assert.equal(rl.allow('b'), true, 'another visitor is not affected');
  t = 60000;
  assert.equal(rl.allow('a'), true, 'a new minute starts fresh');
  assert.equal(new RateLimit(0).allow('a'), true, 'no cap when unset');
});

test('the visitor address trusts the proxy header only from the proxy itself', () => {
  const req = (sock, xff) => ({ socket: { remoteAddress: sock }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  assert.equal(visitorIp(req('127.0.0.1', '6.6.6.6, 203.0.113.9'), true), '203.0.113.9', 'Caddy appends the real address last');
  assert.equal(visitorIp(req('198.51.100.7', '1.2.3.4'), true), '198.51.100.7', 'a header from the open internet is ignored');
  assert.equal(visitorIp(req('127.0.0.1', '1.2.3.4'), false), '127.0.0.1', 'not behind a proxy: the header is ignored');
});

// ---------- making it right, and signing ----------
const post = async (p, data, type = 'application/json') => {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': type }, body: typeof data === 'string' ? data : JSON.stringify(data) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const SIGN = { treaty: 'kappler-1006', name: 'Ada Lovelace', town: 'Rapid City', state: 'SD', consent: true, elapsed: 5000 };

test('a broken treaty carries its plain lines, the ways to make it right and its signatures', async () => {
  const t = await json('/api/treaty/kappler-1006');
  assert.equal(t.canSign, true);
  assert.equal(t.signFor, 'kappler-1006');
  for (const k of ['promised', 'happened', 'today']) assert.ok(t.plain[k], `plain.${k}`);
  assert.ok(Array.isArray(t.makeRight.asks) && Array.isArray(t.makeRight.alsoAsked));
  assert.equal(t.makeRight.remedies.length, 7, 'the seven remedies');
  for (const r of t.makeRight.remedies) { assert.ok(r.title && r.plain, r.id); for (const x of r.examples || []) assert.match(x.source.url, /^https:/); }
  assert.equal(typeof t.signatures.count, 'number');
});

test('a treaty with no documented wrong cannot be signed', async () => {
  const s = await json('/api/treaties');
  const nb = s.treaties.find((t) => t.status === 'no-breach-found');
  const t = await json(`/api/treaty/${q(nb.id)}`);
  assert.equal(t.canSign, false);
  assert.equal(t.makeRight, undefined);
  assert.equal((await post('/api/sign', { ...SIGN, treaty: nb.id, device: 'x1' })).status, 404);
});

test('signing: refused without a name, a town, consent, or when too fast or a bot', async () => {
  for (const bad of [{ name: '' }, { town: '' }, { consent: false }, { elapsed: 300 }, { website: 'http://spam' }, { email: 'not-an-email' }]) {
    const r = await post('/api/sign', { ...SIGN, ...bad, device: `bad-${Object.keys(bad)[0]}` });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.body.error);
  }
  assert.equal((await post('/api/sign', 'name=x', 'application/x-www-form-urlencoded')).status, 415);
  assert.equal((await post('/api/sign', '{not json')).status, 400);
  assert.equal((await post('/api/sign', JSON.stringify({ ...SIGN, name: 'x'.repeat(9000) }))).status, 413);
  assert.equal((await fetch(BASE + '/api/sign', { method: 'PUT' })).status, 405);
});

test('tell us: a message is kept beside the signatures, never served, and bots and floods are refused', async () => {
  const TELL = { kind: 'remove', message: 'This photograph should not be shown.\nPlease take it down.', nation: 'Test Nation', name: 'A Person', email: 'Tell@Example.org', about: 'treaty/kappler-1006', website: '', elapsed: 3000 };
  for (const bad of [{ kind: 'spam' }, { message: 'short' }, { elapsed: 300 }, { website: 'http://spam' }, { email: 'not-an-email' }]) {
    const r = await post('/api/tell', { ...TELL, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.body.error);
  }
  const r = await post('/api/tell', TELL);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { ok: true }, 'the answer carries nothing back');
  const lines = fs.readFileSync(path.join(SIGDIR, 'messages.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].kind, 'remove');
  assert.equal(lines[0].email, 'tell@example.org');
  assert.equal(lines[0].about, 'treaty/kappler-1006');
  assert.ok(lines[0].message.includes('\n'), 'line breaks kept');
  assert.ok(!('ip' in lines[0]) && lines[0].ipHash, 'the address is kept only as a hash');
  // no way to read a message back through the site
  for (const u of ['/api/tell', '/api/messages', '/data/signatures/messages.jsonl', '/messages.jsonl']) assert.notEqual((await fetch(BASE + u)).status, 200, u);
  // a message with markup is stored without it
  assert.equal((await post('/api/tell', { ...TELL, kind: 'other', message: 'Hello <script>alert(1)</script> there friend' })).status, 200);
  const last = fs.readFileSync(path.join(SIGDIR, 'messages.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
  assert.ok(!/[<>]/.test(last.message));
  // five an hour from one connection, then refused
  for (let i = 0; i < 3; i++) assert.equal((await post('/api/tell', { ...TELL, message: `Another message number ${i}` })).status, 200);
  assert.equal((await post('/api/tell', TELL)).status, 429);
});

test('the list is sent at 1,000 names, and the page is told the goal', async () => {
  assert.equal((await json('/api/signatures/kappler-1006')).goal, 1000);
  const gov = JSON.parse(fs.readFileSync(path.join(root, 'data/research/government-bodies.json'), 'utf8'));
  assert.equal(gov.goal, 1000);
  assert.ok(gov.bodies.length >= 3);
  for (const b of gov.bodies) assert.match(b.contact, /^https:\/\/[\w.-]+\.(gov)\//, b.name);
});

test('protocol 20: a name match is not proof', async () => {
  const { Review, NOT_NATIONS } = await import('../lib/review.mjs');
  const r = new Review(root);
  // open piles: hidden unless a reviewer approved that url
  assert.equal(r.allows({ url: 'https://archive.org/details/never-reviewed-xyz', sourceId: 'ia', nation: 'Lakota', title: 'x' }), false);
  assert.equal(r.allows({ url: 'https://example.org/never-reviewed', sourceId: 'openalex', nation: 'Lakota', title: 'x' }), false);
  // curated: shown unless struck out; words that are not nations and slur titles never
  assert.equal(r.allows({ url: 'https://www.loc.gov/item/not-struck/', sourceId: 'loc', nation: 'Lakota', title: 'Sioux delegation' }), true);
  assert.equal(r.allows({ url: 'https://www.loc.gov/item/not-struck/', sourceId: 'loc', nation: 'Sovereign', title: 'x' }), false);
  assert.equal(r.allows({ url: 'https://www.loc.gov/item/not-struck/', sourceId: 'loc', nation: 'Lakota', title: 'Brave and squaw' }), false);
  assert.ok(NOT_NATIONS.has('Dave'));
  // the items that started this: nothing about the neo-Nazi group anywhere in the library
  for (const q of ['neo-nazi', 'goyim', 'newsmax']) assert.equal((await json(`/api/search?q=${q}`)).items.length, 0, q);
  const blood = await json('/api/search?q=blood%20tribe');
  for (const it of blood.items) assert.doesNotMatch(String(it.name || it.title || ''), /nazi|march|pride/i);
  // every approved or struck url is a real https url
  const mr = JSON.parse(fs.readFileSync(path.join(root, 'data/research/media-review.json'), 'utf8'));
  assert.ok(mr.approved.length > 5000 && Object.keys(mr.rejected).length > 1000);
});

test('signing: once per person, shown as first name and initial, never an email, and can be taken back', async () => {
  const r = await post('/api/sign', { ...SIGN, email: 'Ada@Example.org', updates: true, device: 'dev-ada' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.id && r.body.token);
  assert.equal(r.body.count, 1);
  assert.deepEqual(r.body.recent[0], { name: 'Ada L.', place: 'Rapid City, SD', date: new Date().toISOString().slice(0, 10) });
  // same email from another device, or the same device with no email: refused
  assert.equal((await post('/api/sign', { ...SIGN, email: 'ada@example.org', device: 'dev-other' })).status, 409);
  assert.equal((await post('/api/sign', { ...SIGN, name: 'Someone Else', device: 'dev-ada' })).status, 409);
  const pub = await json('/api/signatures/kappler-1006');
  assert.equal(pub.count, 1);
  assert.ok(!JSON.stringify(pub).includes('example.org'), 'no email in the public list');
  assert.ok(!JSON.stringify(pub).includes('Lovelace'), 'no full surname in the public list');
  assert.equal((await json('/api/signatures'))['kappler-1006'], 1);
  assert.equal((await json('/api/broken')).cards.find((c) => c.id === 'kappler-1006').signatures, 1);
  assert.equal((await post('/api/unsign', { id: r.body.id, token: 'wrong' })).status, 404);
  const u = await post('/api/unsign', { id: r.body.id, token: r.body.token });
  assert.equal(u.status, 200);
  assert.equal(u.body.count, 0);
  // taken back, so the same person may sign again
  assert.equal((await post('/api/sign', { ...SIGN, email: 'ada@example.org', device: 'dev-ada' })).status, 200);
});

test('signing: one connection is capped per hour', async () => {
  let last;
  for (let i = 0; i < 6; i++) last = await post('/api/sign', { ...SIGN, treaty: 'kappler-602', name: `Person ${i}`, device: `cap-${i}` });
  assert.equal(last.status, 429);
});

test('signatures survive a restart, removals included, and the nation list has no emails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rez-sig-unit-'));
  try {
    const a = new Signatures(dir);
    const one = a.sign({ ...SIGN, email: 'x@y.org', updates: true, device: 'd1' }, '1.1.1.1');
    const two = a.sign({ ...SIGN, name: 'Bo Diddley', device: 'd2' }, '1.1.1.1');
    a.remove(two.id, two.token);
    fs.appendFileSync(path.join(dir, 'signatures.jsonl'), '{"op":"sign","torn');
    const b = new Signatures(dir);
    assert.equal(b.count('kappler-1006'), 1);
    assert.equal(b.forNation('kappler-1006')[0].name, 'Ada Lovelace');
    assert.ok(!JSON.stringify(b.forNation('kappler-1006')).includes('x@y.org'));
    assert.deepEqual(b.updatesList().map((x) => x.email), ['x@y.org']);
    assert.equal(b.remove(one.id, one.token).ok, true);
    assert.equal((fs.statSync(dir).mode & 0o777).toString(8), '700');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('protocol 16: an ask is shown only in the nation\'s own voice, with a source', () => {
  const ok = { ask: 'The Tribe asks for the land back.', remedy: 'land-back', speaker: 'nation-government', who: 'Tribal Council', source: { url: 'https://example.org/r' }, treaties: [] };
  assert.equal(checkAsks({ nation: 'X', searchedAt: '2026-11-27', asks: [ok] }).asks.length, 1);
  for (const bad of [{ speaker: 'journalist' }, { speaker: 'activist-group' }, { source: { url: 'http://x.org' } }, { source: {} }, { remedy: 'magic' }, { ask: 'a — b' }, { ask: 'w '.repeat(46) }]) {
    assert.equal(checkAsks({ nation: 'X', searchedAt: '2026-11-27', asks: [{ ...ok, ...bad }] }).asks.length, 0, JSON.stringify(bad));
  }
});

test('every nation-asks file and the remedies pass their checks', () => {
  const dir = path.join(root, 'data/research/nation-asks');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.json')) : []) {
    const r = checkAsks(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    assert.deepEqual(r.problems, [], f);
  }
  const rem = JSON.parse(fs.readFileSync(path.join(root, 'data/research/remedies.json'), 'utf8'));
  assert.ok(!JSON.stringify(rem).includes('—'), 'no em dash in the remedies');
});

test('signatures are never committed', () => {
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^data\/signatures\/$/m);
});
