// Loading, indexing, matching, filtering and ordering the film list.
const LETTERS = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', đ: 'd', ð: 'd', ł: 'l', þ: 'th', ı: 'i', '&': 'and' };
const plain = ch => (LETTERS[ch.toLowerCase()] || ch.normalize('NFKD').toLowerCase()).replace(/[^a-z0-9]/g, '');

// A name squeezed to its letters and digits, remembering where each word began
// and which character of the original each letter came from.
export function index(s) {
  let k = '', fresh = true;
  const starts = [], at = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'" || ch === '\u2019' || /[\u0300-\u036f]/.test(ch)) continue;
    const c = plain(ch);
    if (!c) { fresh = true; continue; }
    if (fresh || ch === '&') starts.push(k.length);
    fresh = ch === '&';
    for (let j = 0; j < c.length; j++) at.push(i);
    k += c;
  }
  return { k, starts, at };
}

export const squeeze = s => index(s).k;

// Where q begins a word of the indexed name, or -1.
export function find(ix, q) {
  for (const s of ix.starts) if (ix.k.startsWith(q, s)) return s;
  return -1;
}

// What was typed, as one run of letters and as separate words.
export const query = typed => ({ q: squeeze(typed), words: typed.split(/\s+/).map(squeeze).filter(Boolean) });

// 2 where the run begins a word of the name, 1 where each typed word does, else 0.
export function score(ix, { q, words }) {
  if (find(ix, q) >= 0) return 2;
  return words.length > 1 && words.every(w => find(ix, w) >= 0) ? 1 : 0;
}

export const DB = { films: [], byId: new Map(), genres: [], years: [2000, 2024], both: [], sortedIr: [], sortedGr: [], ready: false };

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

let core, credits;
export const load = () => (core ||= json('/data/films.json').then(({ films, genres }) => {
  films.forEach((f, i) => {
    f.n = i; // position in the popularity order
    f.gap = f.gp == null ? null : f.gp - f.ip;
    DB.byId.set(f.id, f);
  });
  DB.films = films;
  DB.genres = genres;
  DB.years = films.reduce((r, f) => [Math.min(r[0], f.y), Math.max(r[1], f.y)], [9999, 0]);
  DB.both = films.filter(f => f.gp != null);
  DB.sortedIr = DB.both.map(f => f.ir).sort((a, b) => a - b);
  DB.sortedGr = DB.both.map(f => f.gr).sort((a, b) => a - b);
}));

// Cast and studios travel apart from the films, so that the posters need not wait
// for them. DB.ready says they have arrived.
export const loadCredits = () => (credits ||= Promise.all([json('/data/credits.json'), load()]).then(([rows]) => {
  for (const f of DB.films) [f.c, f.s] = rows[f.id];
  DB.ready = true;
}));

// The search indexes are built the first time something is looked for.
export const titleIx = f => (f._t ||= index(f.t));

let people, studios;
export function peopleList() {
  if (people) return people;
  const by = new Map();
  for (const f of DB.films) {
    f._c = f.c.map(name => {
      let p = by.get(name);
      if (!p) by.set(name, p = { name, ix: index(name), n: 0, votes: 0 });
      p.n++;
      p.votes += f.iv || 0;
      return p;
    });
  }
  return (people = [...by.values()].sort((a, b) => b.votes - a.votes));
}

export function studioNames() {
  if (studios) return studios;
  const by = new Map();
  for (const f of DB.films) for (const s of f.s) by.set(s, (by.get(s) || 0) + 1);
  return (studios = [...by].map(([name, n]) => ({ name, n, ix: index(name) })).sort((a, b) => b.n - a.n));
}

// A link may carry another spelling of a name than the one the films now share.
const RENAMED = { MGM: 'Metro-Goldwyn-Mayer' };
function spelled(name, list) {
  if (list.some(x => x.name === name)) return name;
  const k = squeeze(RENAMED[name] || name);
  return list.find(x => x.ix.k === k)?.name || name;
}

// Puts the names in the state into that spelling; true when one changed.
export function respell(s) {
  const was = JSON.stringify([s.cast, s.studio]);
  if (s.cast && !DB.films.some(f => f.c.includes(s.cast))) s.cast = spelled(s.cast, peopleList());
  if (s.studio.length) s.studio = [...new Set(s.studio.map(n => spelled(n, studioNames())))];
  return JSON.stringify([s.cast, s.studio]) !== was;
}

// Mid-rank position (0-100) of a score among the films that carry both ratings.
export function rankOf(sorted, v) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
  const first = lo;
  hi = sorted.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] <= v) lo = m + 1; else hi = m; }
  return ((first + lo) / 2 / sorted.length) * 100;
}

export const slug = g => g.toLowerCase();

export const LENGTHS = [['', 'Any'], ['90', 'Under 90 min'], ['120', 'Under 2 h'], ['long', '2 h or more']];
const fitsLength = (rt, len) => rt != null && (len === 'long' ? rt >= 120 : rt < +len);

export function matches(f, s, skip, want) {
  if (skip !== 'g' && s.g.length && !f.g.some(g => s.g.includes(slug(g)))) return false;
  if (skip !== 'y' && s.y && (f.y < s.y[0] || f.y > s.y[1])) return false;
  if (skip !== 'len' && s.len && !fitsLength(f.rt, s.len)) return false;
  if (skip !== 'studio' && s.studio.length && !f.s.some(x => s.studio.includes(x))) return false;
  if (skip !== 'imdb' && s.imdb && !(f.ir >= s.imdb)) return false;
  if (skip !== 'gr' && s.gr) {
    if (f.gr == null) return false;
    if (s.gr !== 'rated' && !(f.gr >= +s.gr)) return false;
  }
  if (s.cast && !f.c.includes(s.cast)) return false;
  if (want && !score(titleIx(f), want) && !f._c.some(p => score(p.ix, want))) return false;
  return true;
}

export function filtered(s, skip) {
  const want = s.q ? query(s.q) : null;
  if (want && !want.q) return [];
  if (want) peopleList();
  return DB.films.filter(f => matches(f, s, skip, want));
}

const num = v => (v == null ? -1 : v);
const byTitle = new Intl.Collator('en', { numeric: true });
export const SORTS = [['popular', 'Popular'], ['imdb', 'IMDb score'], ['google', 'Google score'], ['newest', 'Newest'], ['az', 'A to Z'], ['split', 'Most split']];

export function ordered(s) {
  let list = filtered(s);
  switch (s.sort) {
    case 'imdb': // thinly voted films follow the rest
      list.sort((a, b) => ((b.iv >= 5000) - (a.iv >= 5000)) || (num(b.ir) - num(a.ir)) || (a.n - b.n));
      break;
    case 'google':
      list.sort((a, b) => ((b.gr != null) - (a.gr != null)) || ((b.gv >= 100) - (a.gv >= 100)) || (num(b.gr) - num(a.gr)) || (a.n - b.n));
      break;
    case 'newest':
      list.sort((a, b) => (b.y - a.y) || (a.n - b.n));
      break;
    case 'az':
      list.sort((a, b) => byTitle.compare(a.t, b.t));
      break;
    case 'split':
      list = list.filter(f => f.gap != null).sort((a, b) => (Math.abs(b.gap) - Math.abs(a.gap)) || (a.n - b.n));
      break;
  }
  return list;
}

const aboutCache = new Map();
export function about(f) {
  if (!aboutCache.has(f.y)) {
    const p = fetch(`/data/about/${f.y}.json`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
    p.catch(() => aboutCache.delete(f.y));
    aboutCache.set(f.y, p);
  }
  return aboutCache.get(f.y).then(j => j[f.id] || null);
}
