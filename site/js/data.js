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

export const DB = { films: [], byId: new Map(), genres: [], years: [2000, 2024], both: [], sortedIr: [], sortedLr: [], sortedGr: [], ready: false };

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
  DB.sortedLr = DB.both.filter(f => f.lr != null).map(f => f.lr).sort((a, b) => a - b);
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

export const HOUSES = [['', 'All films'], ['hollywood', 'Hollywood'], ['bollywood', 'Bollywood']];
export const LENGTHS = [['', 'Any'], ['90', 'Under 90 min'], ['120', 'Under 2 h'], ['long', '2 h or more']];
const fitsLength = (rt, len) => rt != null && (len === 'long' ? rt >= 120 : rt < +len);

export function matches(f, s, skip, want) {
  if (s.house && (s.house === 'bollywood') !== !!f.b) return false;
  if (skip !== 'g' && s.g.length && !f.g.some(g => s.g.includes(slug(g)))) return false;
  if (skip !== 'y' && s.y && (f.y < s.y[0] || f.y > s.y[1])) return false;
  if (skip !== 'len' && s.len && !fitsLength(f.rt, s.len)) return false;
  if (skip !== 'studio' && s.studio.length && !f.s.some(x => s.studio.includes(x))) return false;
  if (skip !== 'imdb' && s.imdb && !(f.ir >= s.imdb)) return false;
  if (skip !== 'lb' && s.lb && !(f.lr >= s.lb)) return false;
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

// The three audiences, in the order they are always shown; weights are held in this
// order too. Under `solid` votes a score is too thin to lead the list. `guess` is how
// much of a film's lead on the other two scores this one usually shares (measured on
// the films that have all three).
export const SOURCES = [
  { key: 'i', name: 'IMDb', scale: 10, value: 'ir', count: 'iv', solid: 5000, guess: 0.9 },
  { key: 'l', name: 'Letterboxd', scale: 5, value: 'lr', count: 'lv', solid: 1000, guess: 0.9 },
  { key: 'g', name: 'Google', scale: 5, value: 'gr', count: 'gv', solid: 100, guess: 0.6 },
];
export const FULL = 50; // the most weight a score can be given
export const EVEN = [25, 25, 25];

// How far each score of a film sits from the average for its source, in standard
// deviations: 4.5 out of 5 is common on Google and rare on Letterboxd.
let spread;
function leads(f) {
  spread ||= SOURCES.map(s => {
    const all = DB.films.map(x => x[s.value]).filter(v => v != null);
    const mean = all.reduce((t, v) => t + v, 0) / all.length;
    return [mean, Math.sqrt(all.reduce((t, v) => t + (v - mean) ** 2, 0) / all.length)];
  });
  return (f._l ||= SOURCES.map((s, i) => (f[s.value] == null ? null : (f[s.value] - spread[i][0]) / spread[i][1])));
}

// One score from the three, by weight. A cautious guess from the others stands in for a
// score the film lacks. `tier` is 2 where over half of the weight rests on
// well-voted scores, 1 where any rests on a real one, else 0.
function mix(f, w) {
  const lead = leads(f), have = lead.filter(v => v != null);
  if (!have.length) return { score: -Infinity, tier: 0 };
  const usual = have.reduce((t, v) => t + v, 0) / have.length;
  let sum = 0, sure = 0, real = 0, all = 0;
  SOURCES.forEach((s, i) => {
    all += w[i];
    sum += w[i] * (lead[i] ?? usual * s.guess);
    if (lead[i] == null) return;
    real += w[i];
    if (f[s.count] >= s.solid) sure += w[i];
  });
  return { score: Math.round((sum / all) * 1e9), tier: sure * 2 > all ? 2 : +(real > 0) }; // whole, so that ties are ties
}

const byTitle = new Intl.Collator('en', { numeric: true });
export const SORTS = [['popular', 'Popular'], ['mix', 'My weights'], ['ratings', 'Most Google ratings'], ['newest', 'Newest'], ['az', 'A to Z'], ['split', 'Most split']];

export function ordered(s) {
  let list = filtered(s);
  switch (s.sort) {
    case 'mix': { // films short of votes, or of the scores that weigh most, follow the rest
      if (!s.w.some(Boolean)) break;
      const by = new Map(list.map(f => [f, mix(f, s.w)]));
      list.sort((a, b) => {
        const x = by.get(a), y = by.get(b);
        return (y.tier - x.tier) || (y.score === x.score ? 0 : y.score - x.score) || (a.n - b.n);
      });
      break;
    }
    case 'ratings':
      list.sort((a, b) => ((b.gv || 0) - (a.gv || 0)) || (a.n - b.n));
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
