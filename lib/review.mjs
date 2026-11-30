// The relevance gate (PROTOCOLS 20). Some sources are open piles that anyone can upload to or
// that were gathered by matching a nation's name (the Internet Archive, OpenAlex, DOAJ). A name
// match is not proof a thing is about that nation: "Blood Tribe" matched a neo-Nazi group,
// "Seneca" a football team. So nothing from those sources is shown until a reviewer has looked at
// it and listed its url in data/research/media-review.json. Missing from the list = not shown.
// Curated collections can also be struck out one by one in the same file ("rejected").
import fs from 'node:fs';
import path from 'node:path';

export const NEEDS_REVIEW = new Set(['ia', 'ia-texts', 'openalex', 'journals', 'doaj']);

// Words that are not nations. The harvest searched for them as if they were, so everything filed
// under them is a name match (Newsmax's "Sovereign Nation", a photographer called Dave).
export const NOT_NATIONS = new Set(['Sovereign', 'Organized', 'Eastern', 'Eagle', 'Dave', 'Guy', 'Jeff', 'Benton', 'Rocky', 'Sachem', 'Chico', 'Cordova', 'Chesapeake']);
// Slurs and scare words in a title. Old captions use them about real people; they are still not
// what a visitor should meet first, so those items are left out rather than retitled.
export const SLUR = /\b(squaws?|redskins?|siwash|savages?|injuns?|half-?breeds?|digger indians?|heathens?|cannibals?|war[- ]whoops?|swastikas?|bucks? and squaws?|captivity|captives?|captured by|barbarity|barbarous|outrages|hostiles|scourge|red[- ]?men)\b/i;

export class Review {
  constructor(root) { this.file = path.join(root, 'data/research/media-review.json'); this.refileFile = path.join(root, 'data/research/media-refile.json'); this.linksFile = path.join(root, 'data/research/label-links.json'); this.cut = {}; this.add = {}; this.sig = null; this.ok = new Set(); this.no = new Set(); this.to = new Map(); }
  #load() {
    let sig = 0;
    try { sig = fs.statSync(this.file).mtimeMs; } catch {}
    try { sig += fs.statSync(this.refileFile).mtimeMs; } catch {}
    try { sig += fs.statSync(this.linksFile).mtimeMs; } catch {}
    if (sig === this.sig) return;
    this.sig = sig;
    this.ok = new Set(); this.no = new Set();
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const u of j.approved || []) this.ok.add(u);
      for (const u of Object.keys(j.rejected || {})) this.no.add(u);
    } catch { /* no file yet: nothing from the open piles is shown */ }
    // Good items that were filed under the wrong nation: url -> { nation, territories }.
    // Homelands a label must not be filed under, or must also be filed under.
    this.cut = {}; this.add = {};
    try { const j = JSON.parse(fs.readFileSync(this.linksFile, 'utf8')); this.cut = j.cut || {}; this.add = j.add || {}; } catch {}
    this.to = new Map();
    try { for (const [u, v] of Object.entries(JSON.parse(fs.readFileSync(this.refileFile, 'utf8')).items || {})) this.to.set(u, v); } catch {}
  }
  get signature() { this.#load(); return String(this.sig); }
  // Puts an item under the nation a reviewer found it belongs to. Returns the item to use.
  refiled(it) {
    this.#load();
    const v = it && this.to.get(it.url);
    let out = it;
    if (v) { out = { ...it, nation: v.nation, territories: v.territories || [] }; delete out.nationAliases; }
    const cut = out && this.cut[out.nation], add = out && this.add[out.nation];
    if ((cut || add) && Array.isArray(out.territories)) {
      const t = out.territories.filter((id) => !cut?.includes(id));
      for (const id of add || []) if (!t.includes(id)) t.push(id);
      out = { ...out, territories: t };
    }
    return out;
  }
  // true = may be shown
  allows(it) {
    this.#load();
    if (!it || !it.url || this.no.has(it.url)) return false;
    if (NOT_NATIONS.has(it.nation) || SLUR.test(String(it.title || ''))) return false;
    return NEEDS_REVIEW.has(it.sourceId) ? this.ok.has(it.url) : true;
  }
}
