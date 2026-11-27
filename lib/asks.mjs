// "How to make it right" (PROTOCOLS 16-17), in one place: what a nation has itself asked for,
// and the fixed set of remedies. Used by the store when it loads and by
// scripts/research/check-asks.mjs, so a remedy is never put in a nation's mouth.

// Who may speak for a nation. A journalist's or an outside group's view is not a nation's ask.
export const SPEAKERS = new Set(['nation-government', 'elected-leader', 'nation-resolution', 'testimony', 'nation-publication', 'nation-lawsuit']);
// What kind of making-right the nation asks for; the same ids as remedies.json.
export const REMEDY_IDS = ['land-back', 'co-management', 'rights-honored', 'restitution', 'consent', 'private-return', 'support-nation'];

const isUrl = (u) => typeof u === 'string' && /^https:\/\/[^\s]+\.[^\s]+/.test(u);
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const dash = (s) => /—/.test(String(s || ''));

// One nation's file: { nation, searchedAt, asks: [...], searched: [where looked] }
export function checkAsks(f, treatyIds = null) {
  const problems = [];
  if (!f || typeof f !== 'object') return { asks: [], problems: ['not an object'] };
  if (!f.nation) problems.push('missing nation');
  if (!f.searchedAt) problems.push('missing searchedAt');
  const good = [];
  for (const [i, a] of (Array.isArray(f.asks) ? f.asks : []).entries()) {
    const at = `ask ${i + 1}`;
    const bad = [];
    if (!a.ask || !String(a.ask).trim()) bad.push('says nothing');
    if (words(a.ask) > 45) bad.push('ask longer than 45 words');
    if (!SPEAKERS.has(a.speaker)) bad.push(`speaker "${a.speaker}" is not the nation (one of ${[...SPEAKERS].join(', ')})`);
    if (!a.who) bad.push('no who (the body or leader that asked)');
    if (!REMEDY_IDS.includes(a.remedy)) bad.push(`remedy "${a.remedy}" unknown`);
    if (!isUrl(a.source?.url)) bad.push('no https source url');
    if (a.quote && words(a.quote) > 25) bad.push('quote longer than 25 words');
    if ([a.ask, a.quote, a.who].some(dash)) bad.push('contains an em dash');
    const tr = Array.isArray(a.treaties) ? a.treaties : [];
    if (treatyIds) for (const id of tr) if (!treatyIds.has(id)) bad.push(`unknown treaty "${id}"`);
    if (bad.length) { problems.push(...bad.map((b) => `${at}: ${b}`)); continue; }
    good.push({ ...a, treaties: tr });
  }
  return { asks: good, problems };
}
