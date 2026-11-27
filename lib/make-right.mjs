// "How to make it right" for one treaty: first what its nations have asked for themselves
// (data/research/nation-asks, each passed through checkAsks), then the fixed remedies
// (data/research/remedies.json), with the kinds the nations asked for put first.
import fs from 'node:fs';
import path from 'node:path';
import { checkAsks, REMEDY_IDS } from './asks.mjs';

export class MakeRight {
  constructor(root) {
    this.root = root;
    this.dir = path.join(root, 'data/research/nation-asks');
    this.remFile = path.join(root, 'data/research/remedies.json');
    this.sig = null;
    this.at = 0;
  }

  #load() {
    if (this.data && Date.now() - this.at < 4000) return this.data;
    this.at = Date.now();
    const stat = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
    let files = [];
    try { files = fs.readdirSync(this.dir).filter((f) => f.endsWith('.json')); } catch {}
    const sig = `${stat(this.remFile)}|${files.map((f) => f + stat(path.join(this.dir, f))).join('|')}`;
    if (sig === this.sig && this.data) return this.data;
    let remedies = [];
    try { remedies = JSON.parse(fs.readFileSync(this.remFile, 'utf8')).filter((r) => REMEDY_IDS.includes(r.id)); } catch {}
    const byNation = new Map();
    for (const f of files) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8'));
        const { asks } = checkAsks(j);
        byNation.set(j.nation, { asks, searchedAt: j.searchedAt || null });
      } catch {}
    }
    this.sig = sig;
    this.data = { remedies, byNation };
    return this.data;
  }

  // nations: the treaty's present-day nations; ids: this treaty and any row recording the same taking.
  forTreaty(nations, ids) {
    const d = this.#load();
    const idSet = new Set(ids);
    const specific = [], general = [], seen = new Set();
    let searched = 0;
    for (const n of nations) {
      const e = d.byNation.get(n);
      if (!e) continue;
      searched++;
      for (const a of e.asks) {
        const key = `${a.remedy}|${a.ask}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const out = { nation: n, ask: a.ask, remedy: a.remedy, who: a.who, date: a.date || null, quote: a.quote || null, source: a.source };
        if (a.treaties.some((t) => idSet.has(t))) specific.push(out);
        else if (!a.treaties.length) general.push(out);
      }
    }
    const asked = new Set([...specific, ...general].map((a) => a.remedy));
    const remedies = [...d.remedies].sort((a, b) => (asked.has(b.id) ? 1 : 0) - (asked.has(a.id) ? 1 : 0))
      .map((r) => ({ ...r, askedFor: asked.has(r.id) }));
    return { asks: specific, alsoAsked: general.slice(0, 6), nationsSearched: searched, nationsTotal: nations.length, remedies };
  }
}
