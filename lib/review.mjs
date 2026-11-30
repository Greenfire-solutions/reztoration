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
export const NOT_NATIONS = new Set(['Sovereign', 'Organized', 'Eastern', 'Eagle', 'Dave', 'Guy', 'Jeff', 'Benton', 'Rocky', 'Han', 'Chico', 'Cordova', 'Chesapeake']);
// Slurs and scare words in a title. Old captions use them about real people; they are still not
// what a visitor should meet first, so those items are left out rather than retitled.
export const SLUR = /\b(squaws?|redskins?|siwash|savages?|injuns?|half-?breeds?|digger indians?|heathens?|cannibals?|war[- ]whoops?|swastikas?|bucks? and squaws?|captivity|captives?|captured by|barbarity|barbarous|outrages|hostiles|scourge|red[- ]?men)\b/i;

export class Review {
  constructor(root) { this.file = path.join(root, 'data/research/media-review.json'); this.sig = null; this.ok = new Set(); this.no = new Set(); }
  #load() {
    let sig = 0;
    try { sig = fs.statSync(this.file).mtimeMs; } catch {}
    if (sig === this.sig) return;
    this.sig = sig;
    this.ok = new Set(); this.no = new Set();
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const u of j.approved || []) this.ok.add(u);
      for (const u of Object.keys(j.rejected || {})) this.no.add(u);
    } catch { /* no file yet: nothing from the open piles is shown */ }
  }
  get signature() { this.#load(); return String(this.sig); }
  // true = may be shown
  allows(it) {
    this.#load();
    if (!it || !it.url || this.no.has(it.url)) return false;
    if (NOT_NATIONS.has(it.nation) || SLUR.test(String(it.title || ''))) return false;
    return NEEDS_REVIEW.has(it.sourceId) ? this.ok.has(it.url) : true;
  }
}
