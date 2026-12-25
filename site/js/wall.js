// The poster wall. Only the rows near the screen exist; the rest is height.
import { $, $$, esc, art, one, filmUrl } from './ui.js';
import { keepButton } from './keep.js';

const phone = matchMedia('(max-width: 699px)');
const MARGIN = 900; // how far above and below the screen rows are kept

let wall, list = [], byYear = false;
let rows = [], cols = 1, width = 0, drawn = new Map();
let focusI = 0, openId = '', held = null;

const label = f => `${f.t}, ${f.y}${f.ir == null ? '' : `, IMDb ${one(f.ir)} out of 10`}${f.gr == null ? '' : `, Google ${one(f.gr)} out of 5`}`;

function tile(i) {
  const f = list[i], stop = i === focusI ? 0 : -1;
  return `<div class="tile${f.id === openId ? ' is-open' : ''}" data-id="${f.id}"><a class="tile-link" href="${filmUrl(f.id)}${location.search}" data-open data-id="${f.id}" data-i="${i}" tabindex="${stop}" aria-label="${esc(label(f))}"><span class="tile-art">${art(f, { eager: i < 14 })}<span class="tile-name" aria-hidden="true">${esc(f.t)}<small>${f.y}</small></span></span><span class="sc" aria-hidden="true">${f.ir == null ? '' : `<b class="sc-i">${one(f.ir)}</b>`}${f.gr == null ? '' : `<b class="sc-g">${one(f.gr)}</b>`}</span></a>${keepButton(f, stop)}</div>`;
}

// Work out where every row sits without building any of them.
function layout() {
  width = wall.clientWidth;
  if (!width) return false;
  const small = phone.matches;
  const gap = small ? 10 : 16;
  const rowGap = small ? 14 : 22;
  const scoreH = small ? 38 : 46;
  const headH = small ? 92 : 124;
  cols = small ? 3 : Math.max(2, Math.floor((width + gap) / (152 + gap)));
  const tileH = Math.round(((width - gap * (cols - 1)) / cols) * 1.5) + scoreH;
  rows = [];
  let y = 0, year = null;
  for (let i = 0; i < list.length;) {
    if (byYear && list[i].y !== year) {
      year = list[i].y;
      rows.push({ y, h: headH, year });
      y += headH;
    }
    let to = i + 1;
    while (to < list.length && to < i + cols && (!byYear || list[to].y === year)) to++;
    rows.push({ y, h: tileH, from: i, to });
    y += tileH + rowGap;
    i = to;
  }
  wall.style.setProperty('--cols', cols);
  wall.style.setProperty('--gap', gap + 'px');
  wall.style.height = y + 'px';
  drawn.forEach(n => n.remove());
  drawn.clear();
  return true;
}

function firstRowBelow(y) {
  let lo = 0, hi = rows.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m].y + rows[m].h < y) lo = m + 1; else hi = m; }
  return lo;
}

function build(k) {
  const r = rows[k];
  const el = document.createElement(r.year ? 'h2' : 'div');
  el.className = r.year ? 'wrow year' : 'wrow';
  el.style.top = r.y + 'px';
  if (r.year) {
    el.style.height = r.h + 'px';
    el.textContent = r.year;
  } else {
    let html = '';
    for (let i = r.from; i < r.to; i++) html += tile(i);
    el.innerHTML = html;
  }
  return el;
}

function paint() {
  if (!wall.offsetParent || !rows.length) return;
  const top = -wall.getBoundingClientRect().top;
  const first = firstRowBelow(top - MARGIN);
  let last = first;
  while (last < rows.length && rows[last].y < top + innerHeight + MARGIN) last++;
  for (const [k, el] of drawn) {
    // The focused row stays, so that the keyboard does not lose its place.
    if ((k < first || k >= last) && !el.contains(document.activeElement)) { el.remove(); drawn.delete(k); }
  }
  let changed = false;
  for (let k = first; k < last; k++) {
    if (drawn.has(k)) continue;
    const el = build(k);
    let after = null, at = Infinity;
    for (const [j, other] of drawn) if (j > k && j < at) { at = j; after = other; }
    wall.insertBefore(el, after);
    drawn.set(k, el);
    changed = true;
  }
  if (changed && !$('.tile-link[tabindex="0"]', wall)) {
    const t = $('.tile-link', wall);
    if (t) { t.tabIndex = 0; t.nextElementSibling.tabIndex = 0; }
  }
}

const rowOf = i => rows.findIndex(r => !r.year && i >= r.from && i < r.to);

// The width changed (window, or a film opened beside the wall): the same films stay in view.
function relayout() {
  if (!list.length || !wall.clientWidth || wall.clientWidth === width) return;
  const top = wall.getBoundingClientRect().top;
  let item = -1, pos = 0;
  if (held && performance.now() - held.at < 1500) ({ item, pos } = held);
  held = null;
  if (item < 0 && top < 0) {
    let k = firstRowBelow(120 - top);
    while (rows[k]?.year) k++;
    if (rows[k]) { item = rows[k].from; pos = top + rows[k].y; }
  }
  layout();
  if (item >= 0) {
    const k = rowOf(item);
    if (k >= 0) scrollBy({ top: wall.getBoundingClientRect().top + rows[k].y - pos, behavior: 'instant' });
  }
  paint();
}

export function initWall() {
  wall = $('#wall');
  let waiting = false;
  addEventListener('scroll', () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; paint(); });
  }, { passive: true });
  new ResizeObserver(relayout).observe(wall);
  addEventListener('resize', paint);
  wall.addEventListener('keydown', keys);
  wall.addEventListener('focusin', e => {
    const t = e.target.closest('.tile');
    if (!t) return;
    $$('[tabindex="0"]', wall).forEach(x => { x.tabIndex = -1; });
    const a = t.firstElementChild;
    a.tabIndex = 0;
    a.nextElementSibling.tabIndex = 0;
    focusI = +a.dataset.i;
  });
}

export function showWall(next, { sort }) {
  list = next;
  byYear = sort === 'newest';
  focusI = 0;
  width = 0;
  wall.classList.remove('is-loading');
  wall.style.height = '0px';
  drawn.forEach(n => n.remove());
  drawn.clear();
  wall.textContent = '';
  rows = [];
  if (list.length && layout()) paint();
}

// Coming back to a wall that was hidden.
export function refreshWall() {
  if (!list.length) return;
  if (wall.clientWidth !== width) layout();
  paint();
}

export function mark(id) {
  openId = id;
  $$('.tile.is-open', wall).forEach(t => t.classList.remove('is-open'));
  if (id) $(`.tile[data-id="${CSS.escape(id)}"]`, wall)?.classList.add('is-open');
}

// Called before a film opens or closes: if its poster is on screen, it stays where it is.
export function holdPlace(id) {
  const t = id && $(`.tile[data-id="${CSS.escape(id)}"]`, wall);
  const r = t && t.getBoundingClientRect();
  held = r && r.bottom > 0 && r.top < innerHeight
    ? { item: +t.firstElementChild.dataset.i, pos: r.top, at: performance.now() } : null;
}
export const current = () => list;
export const tileLink = id => $(`.tile-link[data-id="${CSS.escape(id)}"]`, wall);

function keys(e) {
  const t = e.target.closest('.tile-link');
  if (!t || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const i = +t.dataset.i;
  let next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: list.length - 1 }[e.key];
  if (next === undefined) {
    const d = e.key === 'ArrowUp' ? -1 : 1;
    const here = rowOf(i);
    let k = here + d;
    while (rows[k]?.year) k += d;
    next = rows[k] ? Math.min(rows[k].from + (i - rows[here].from), rows[k].to - 1) : i;
  }
  next = Math.max(0, Math.min(list.length - 1, next));
  const r = rows[rowOf(next)];
  const y = wall.getBoundingClientRect().top + r.y;
  if (y < 130) scrollBy({ top: y - 140, behavior: 'instant' });
  else if (y + r.h > innerHeight) scrollBy({ top: Math.min(y - 140, y + r.h - innerHeight + 12), behavior: 'instant' });
  focusI = next;
  paint();
  $(`.tile-link[data-i="${next}"]`, wall)?.focus({ preventScroll: true });
}
