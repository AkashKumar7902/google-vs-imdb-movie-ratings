// Everything the page shows is written in the address.
import { SORTS, LENGTHS, HOUSES, EVEN, FULL } from './data.js';

export const S = { view: 'films', house: '', q: '', cast: '', g: [], y: null, len: '', studio: [], imdb: 0, lb: 0, gr: '', sort: 'popular', w: EVEN, by: '', f: '' };

// Weights are written IMDb-Letterboxd-Google. Links from when a list was ordered by
// one score alone give that score all of the weight.
const ALONE = { imdb: [FULL, 0, 0], google: [0, 0, FULL] };

export function read() {
  const p = new URLSearchParams(location.search);
  S.view = p.get('view') === 'split' ? 'split' : 'films';
  S.house = HOUSES.some(([k]) => k === p.get('from')) ? p.get('from') : '';
  S.q = p.get('q') || '';
  S.cast = p.get('cast') || '';
  S.g = (p.get('g') || '').split(',').filter(Boolean);
  const y = /^(\d{4})-(\d{4})$/.exec(p.get('y') || '');
  S.y = y ? [+y[1], +y[2]] : null;
  S.len = LENGTHS.some(([k]) => k === p.get('len')) ? p.get('len') : '';
  S.studio = (p.get('studio') || '').split('|').filter(Boolean);
  S.imdb = [6, 7, 8].includes(+p.get('imdb')) ? +p.get('imdb') : 0;
  S.gr = ['rated', '4', '4.5'].includes(p.get('gr')) ? p.get('gr') : '';
  S.lb = [3, 3.5, 4].includes(+p.get('lb')) ? +p.get('lb') : 0;
  const sort = p.get('sort'), w = /^(\d{1,2})-(\d{1,2})-(\d{1,2})$/.exec(p.get('w') || '');
  S.w = ALONE[sort] || (w ? w.slice(1).map(n => Math.min(FULL, +n)) : EVEN);
  S.sort = ALONE[sort] ? 'mix' : SORTS.some(([k]) => k === sort) ? sort : 'popular';
  S.by = ['studios', 'actors'].includes(p.get('by')) ? p.get('by') : '';
  S.f = /^\/film\/(tt\d+)\/?$/.exec(location.pathname)?.[1] || '';
}

// A film has its own path; the filters ride along in the query.
export function href(patch = {}) {
  const s = { ...S, ...patch };
  const p = new URLSearchParams();
  if (s.view === 'split') p.set('view', 'split');
  if (s.house) p.set('from', s.house);
  if (s.q) p.set('q', s.q);
  if (s.cast) p.set('cast', s.cast);
  if (s.g.length) p.set('g', s.g.join(','));
  if (s.y) p.set('y', s.y.join('-'));
  if (s.len) p.set('len', s.len);
  if (s.studio.length) p.set('studio', s.studio.join('|'));
  if (s.imdb) p.set('imdb', s.imdb);
  if (s.lb) p.set('lb', s.lb);
  if (s.gr) p.set('gr', s.gr);
  if (s.sort !== 'popular') p.set('sort', s.sort);
  if (s.w.join() !== EVEN.join()) p.set('w', s.w.join('-'));
  if (s.view === 'split' && s.by) p.set('by', s.by);
  const q = p.toString().replace(/%2C/g, ',');
  return (s.f ? `/film/${s.f}` : '/') + (q ? '?' + q : '');
}

export const listKey = () => JSON.stringify([S.house, S.q, S.cast, S.g, S.y, S.len, S.studio, S.imdb, S.lb, S.gr, S.sort, S.sort === 'mix' && S.w]);
export const anyFilter = () => !!(S.house || S.q || S.cast || S.g.length || S.y || S.len || S.studio.length || S.imdb || S.lb || S.gr);
export const CLEAR = { house: '', q: '', cast: '', g: [], y: null, len: '', studio: [], imdb: 0, lb: 0, gr: '' };
