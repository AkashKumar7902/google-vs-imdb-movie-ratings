// Everything the page shows is written in the address.
import { SORTS, LENGTHS } from './data.js';

export const S = { view: 'films', q: '', cast: '', g: [], y: null, len: '', studio: [], imdb: 0, gr: '', sort: 'popular', by: '', f: '' };

export function read() {
  const p = new URLSearchParams(location.search);
  S.view = p.get('view') === 'split' ? 'split' : 'films';
  S.q = p.get('q') || '';
  S.cast = p.get('cast') || '';
  S.g = (p.get('g') || '').split(',').filter(Boolean);
  const y = /^(\d{4})-(\d{4})$/.exec(p.get('y') || '');
  S.y = y ? [+y[1], +y[2]] : null;
  S.len = LENGTHS.some(([k]) => k === p.get('len')) ? p.get('len') : '';
  S.studio = (p.get('studio') || '').split('|').filter(Boolean);
  S.imdb = [6, 7, 8].includes(+p.get('imdb')) ? +p.get('imdb') : 0;
  S.gr = ['rated', '4', '4.5'].includes(p.get('gr')) ? p.get('gr') : '';
  S.sort = SORTS.some(([k]) => k === p.get('sort')) ? p.get('sort') : 'popular';
  S.by = ['studios', 'actors'].includes(p.get('by')) ? p.get('by') : '';
  S.f = /^\/film\/(tt\d+)\/?$/.exec(location.pathname)?.[1] || '';
}

// A film has its own path; the filters ride along in the query.
export function href(patch = {}) {
  const s = { ...S, ...patch };
  const p = new URLSearchParams();
  if (s.view === 'split') p.set('view', 'split');
  if (s.q) p.set('q', s.q);
  if (s.cast) p.set('cast', s.cast);
  if (s.g.length) p.set('g', s.g.join(','));
  if (s.y) p.set('y', s.y.join('-'));
  if (s.len) p.set('len', s.len);
  if (s.studio.length) p.set('studio', s.studio.join('|'));
  if (s.imdb) p.set('imdb', s.imdb);
  if (s.gr) p.set('gr', s.gr);
  if (s.sort !== 'popular') p.set('sort', s.sort);
  if (s.view === 'split' && s.by) p.set('by', s.by);
  const q = p.toString().replace(/%2C/g, ',');
  return (s.f ? `/film/${s.f}` : '/') + (q ? '?' + q : '');
}

export const listKey = () => JSON.stringify([S.q, S.cast, S.g, S.y, S.len, S.studio, S.imdb, S.gr, S.sort]);
export const anyFilter = () => !!(S.q || S.cast || S.g.length || S.y || S.len || S.studio.length || S.imdb || S.gr);
export const CLEAR = { q: '', cast: '', g: [], y: null, len: '', studio: [], imdb: 0, gr: '' };
