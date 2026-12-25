// The filter bar. Each button's label is its state; the same panels stack in a sheet
// when the bar is narrow.
import { DB, SORTS, LENGTHS, SOURCES, HOUSES, FULL, EVEN, filtered, squeeze, find, slug, studioNames } from './data.js';
import { $, $$, esc, nf, icon, films } from './ui.js';
import { S, CLEAR, anyFilter } from './state.js';

let bar, pop, sheet, apply, pick, open = '', studioQuery = '';

const genreNames = () => S.g.map(v => DB.genres.find(x => slug(x) === v) || v);
const brief = list => (list.length > 2 ? `${list[0]} and ${list.length - 1} more` : list.join(', '));
const yearLabel = y => (y[0] === y[1] ? `${y[0]}` : `${y[0]} to ${y[1]}`);

const FACETS = [
  { key: 'g', name: 'Genre', on: () => S.g.length, label: () => brief(genreNames()) },
  { key: 'y', name: 'Years', on: () => S.y, label: () => yearLabel(S.y) },
  { key: 'len', name: 'Length', on: () => S.len, label: () => LENGTHS.find(([k]) => k === S.len)[1] },
  { key: 'studio', name: 'Studio', on: () => S.studio.length, label: () => brief(S.studio) },
  { key: 'imdb', name: 'IMDb', on: () => S.imdb, label: () => `IMDb ${S.imdb}+` },
  { key: 'lb', name: 'Letterboxd', on: () => S.lb, label: () => `Letterboxd ${S.lb}+` },
  { key: 'gr', name: 'Google', on: () => S.gr, label: () => (S.gr === 'rated' ? 'Google rated' : `Google ${S.gr}+`) },
];

function genrePanel() {
  const counts = new Map();
  for (const f of filtered(S, 'g')) for (const g of f.g) counts.set(g, (counts.get(g) || 0) + 1);
  return `<div class="checks">${DB.genres.map(g => {
    const n = counts.get(g) || 0;
    return `<label class="check${n ? '' : ' is-none'}"><input type="checkbox" data-k="g:${slug(g)}" data-genre="${slug(g)}"${S.g.includes(slug(g)) ? ' checked' : ''}><span>${g}</span><small>${nf(n)}</small></label>`;
  }).join('')}</div>`;
}

function yearPanel() {
  const [lo, hi] = DB.years;
  const counts = new Array(hi - lo + 1).fill(0);
  for (const f of filtered(S, 'y')) counts[f.y - lo]++;
  const top = Math.max(1, ...counts);
  const sel = S.y || [lo, hi];
  return `<div class="histo">${counts.map((n, i) => {
    const y = lo + i, on = S.y && y >= sel[0] && y <= sel[1];
    return `<button type="button" class="histo-bar${on ? ' is-on' : ''}${S.y && !on ? ' is-off' : ''}" data-year="${y}" data-k="yr:${y}" aria-label="${y}, ${films(n)}" aria-pressed="${!!on}"><i style="height:${Math.max(n ? 4 : 0, (n / top) * 100).toFixed(1)}%"></i></button>`;
  }).join('')}</div><div class="histo-axis"><span>${lo}</span><span class="histo-read">${S.y ? yearLabel(S.y) : ''}</span><span>${hi}</span></div>
<div class="range"><label>From <input type="number" inputmode="numeric" name="from" data-k="from" min="${lo}" max="${hi}" value="${sel[0]}"></label><label>To <input type="number" inputmode="numeric" name="to" data-k="to" min="${lo}" max="${hi}" value="${sel[1]}"></label></div>`;
}

function studioList() {
  if (!DB.ready) return '<p class="none is-loading" aria-label="Loading"></p>';
  const counts = new Map();
  for (const f of filtered(S, 'studio')) for (const s of f.s) counts.set(s, (counts.get(s) || 0) + 1);
  const q = squeeze(studioQuery);
  const pool = q
    ? studioNames().filter(s => find(s.ix, q) >= 0)
    : [...studioNames()].sort((a, b) => (counts.get(b.name) || 0) - (counts.get(a.name) || 0));
  const rows = [...S.studio, ...pool.map(s => s.name).filter(n => !S.studio.includes(n))].slice(0, Math.max(12, S.studio.length));
  if (!rows.length) return '<p class="none">No studio by that name</p>';
  return rows.map(n => `<label class="check${counts.get(n) ? '' : ' is-none'}"><input type="checkbox" data-k="s:${esc(n)}" data-studio="${esc(n)}"${S.studio.includes(n) ? ' checked' : ''}><span>${esc(n)}</span><small>${nf(counts.get(n) || 0)}</small></label>`).join('');
}

const studioPanel = () => `<input type="search" class="field" name="studio" data-k="studioq" placeholder="Studio name" aria-label="Find a studio" autocomplete="off" value="${esc(studioQuery)}"><div class="checks checks-one studio-list">${studioList()}</div>`;

const segmented = (name, options, value, where) => `<div class="seg" role="radiogroup" aria-label="${name}">${options.map(([v, t]) => `<label><input type="radio" name="${where}-${name}" data-seg="${name}" data-k="${name}:${v}" value="${v}"${String(value) === String(v) ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>`;

// ---------- weights: how much each score counts towards the order ----------
let draft = null, timer = 0, weighing = false;
const before = [...EVEN]; // what a score goes back to when it is ticked again
const weights = () => draft || S.w;
const alone = i => SOURCES.map((_, j) => (i === j ? FULL : 0));
const PRESETS = [['Even', EVEN], ...SOURCES.map((s, i) => [`${s.name} only`, alone(i)])];
const parts = w => { const all = w[0] + w[1] + w[2]; return w.map(n => (all ? (n / all) * 100 : 0)); };
// Which preset the weights amount to: 10-10-10 orders films just as 25-25-25 does.
const presetOf = w => PRESETS.findIndex(([, p]) => parts(p).every((x, i) => Math.abs(x - parts(w)[i]) < 0.01));

const mixPanel = where => `<div class="mix">${SOURCES.map((s, i) => `<div class="mix-row mix-${s.key}" data-row="${i}"><label class="check mix-name"><input type="checkbox" data-k="mc:${i}" data-count="${i}" aria-label="Count the ${s.name} score"><span>${s.name}</span></label><input type="range" min="0" max="${FULL}" step="1" data-k="mw:${i}" data-weight="${i}" aria-label="${s.name} weight"><output class="mix-num" aria-hidden="true"><b></b>/${FULL}</output></div>`).join('')}
<div class="seg mix-presets" role="radiogroup" aria-label="Ready-made weights">${PRESETS.map(([name], i) => `<label><input type="radio" name="${where}-preset" data-k="mp:${i}" data-preset="${i}"><span>${name}</span></label>`).join('')}</div>
<p class="mix-note"></p></div>`;

// Set in place, so that a slider being dragged is never replaced under the finger.
function syncMix() {
  const w = weights(), share = parts(w), preset = presetOf(w);
  for (const root of [pop, sheet]) {
    $$('[data-row]', root).forEach((row, i) => {
      const range = $('[data-weight]', row);
      if (+range.value !== w[i]) range.value = w[i];
      range.style.setProperty('--at', w[i] / FULL);
      range.setAttribute('aria-valuetext', `${w[i]} out of ${FULL}, ${Math.round(share[i])}% of the order`);
      $('[data-count]', row).checked = w[i] > 0;
      $('.mix-num b', row).textContent = w[i];
      row.classList.toggle('is-none', !w[i]);
    });
    $$('[data-preset]', root).forEach((r, i) => { r.checked = i === preset; });
    const note = $('.mix-note', root);
    if (note) note.textContent = share.some(Boolean) ? 'Each score counts by how far it is above or below its own average, so /10 and /5 compare fairly. Where a film lacks one, a cautious guess stands in.' : 'Give at least one score some weight.';
  }
  const key = $('.key', bar);
  $$('.key-bar i', key).forEach((el, i) => { el.style.flexGrow = share[i]; });
  key.setAttribute('aria-label', `Weights: ${SOURCES.map((s, i) => `${s.name} ${w[i]}`).join(', ')}`);
}

function flush() {
  clearTimeout(timer);
  timer = 0;
  if (!draft) return;
  const w = draft;
  draft = null;
  weighing = true;
  apply({ sort: 'mix', w });
  weighing = false;
}

// The numbers follow the finger; the films follow a few times a second.
function weigh(w, now) {
  draft = w;
  syncMix();
  if (now) flush();
  else timer ||= setTimeout(flush, 150);
}
const withWeight = (i, n) => weights().map((x, j) => (j === i ? n : x));

const PANELS = {
  mix: mixPanel,
  g: genrePanel,
  y: yearPanel,
  len: where => segmented('len', LENGTHS, S.len, where),
  studio: studioPanel,
  imdb: where => segmented('imdb', [[0, 'Any'], [6, '6+'], [7, '7+'], [8, '8+']], S.imdb, where),
  lb: where => segmented('lb', [[0, 'Any'], [3, '3+'], [3.5, '3.5+'], [4, '4+']], S.lb, where),
  gr: where => segmented('gr', [['', 'Any'], ['rated', 'Rated'], ['4', '4+'], ['4.5', '4.5+']], S.gr, where),
};
const NAMES = { len: 'Length', mix: 'Weights', imdb: 'IMDb score', lb: 'Letterboxd score', gr: 'Google score' };

const sortPanel = () => `<div class="checks">${SORTS.map(([v, t]) => `<label class="check"><input type="radio" name="sheet-sort" data-seg="sort" data-k="sort:${v}" value="${v}"${S.sort === v ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>`;

function paintBar(total) {
  const on = FACETS.filter(f => f.on()).length + (S.house ? 1 : 0) + (S.q ? 1 : 0) + (S.cast ? 1 : 0);
  const house = HOUSES.find(([k]) => k === S.house)[1];
  const tokens = [
    S.house ? `<button type="button" class="token" data-drop="house" data-k="t:house" aria-label="Show all films, not only ${house}"><span>${house}</span>${icon('x', 14)}</button>` : '',
    S.q ? `<button type="button" class="token" data-drop="q" data-k="t:q" aria-label="Remove search ${esc(S.q)}"><span>“${esc(S.q)}”</span>${icon('x', 14)}</button>` : '',
    S.cast ? `<button type="button" class="token" data-drop="cast" data-k="t:cast" aria-label="Remove ${esc(S.cast)}"><span>${esc(S.cast)}</span>${icon('x', 14)}</button>` : '',
  ].join('');
  const focused = bar.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  $('.bar-tools', bar).innerHTML = `${tokens}${FACETS.map(f => `<button type="button" class="facet${f.on() ? ' is-on' : ''}" data-facet="${f.key}" data-k="f:${f.key}" aria-expanded="${open === f.key}" aria-haspopup="dialog"><span>${esc(f.on() ? f.label() : f.name)}</span>${icon('down', 14)}</button>`).join('')}
<button type="button" class="facet facet-all${on ? ' is-on' : ''}" data-all data-k="all">Filters${on ? ` (${on})` : ''}</button>${anyFilter() ? '<button type="button" class="clear" data-clear data-k="clear">Clear</button>' : ''}`;
  $('.sort select', bar).value = S.sort;
  const key = $('.key', bar);
  key.classList.toggle('is-on', S.sort === 'mix');
  key.setAttribute('aria-expanded', String(open === 'mix'));
  syncMix();
  $('.sort', bar).classList.toggle('is-off', S.view === 'split');
  // With nothing to pick from, there is nothing to pick and no scores to name.
  bar.classList.toggle('is-none', !total);
  $('.pick', bar).innerHTML = total > 1 ? `<span class="pick-long">Pick one of </span><b>${nf(total)}</b>` : 'Open the one film';
  $('.count', bar).textContent = films(total);
  // Where the focused button is gone (Clear, a removed token), the first one left takes it.
  if (focused) ($(`[data-k="${CSS.escape(focused)}"]`, bar) || $$('.token, .facet', bar).find(b => b.offsetParent))?.focus({ preventScroll: true });
}

function paintPop() {
  if (!open) { pop.hidden = true; return; }
  const btn = $(`[data-facet="${open}"]`, bar);
  if (!btn || !btn.offsetParent) return shut();
  if (open === 'mix' && !pop.hidden && $('.mix', pop)) return; // kept up to date by syncMix
  const keep = pop.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  pop.className = 'pop pop-' + open;
  pop.setAttribute('aria-label', NAMES[open] || FACETS.find(f => f.key === open).name);
  pop.innerHTML = PANELS[open]('pop');
  pop.hidden = false;
  if (open === 'mix') syncMix();
  // Never past the foot of the screen.
  pop.style.maxHeight = '';
  const below = innerHeight - pop.getBoundingClientRect().top - 12;
  if (pop.offsetHeight > below) pop.style.maxHeight = Math.max(220, below) + 'px';
  const room = bar.clientWidth;
  pop.style.left = Math.max(0, Math.min(btn.getBoundingClientRect().left - bar.getBoundingClientRect().left, room - pop.offsetWidth)) + 'px';
  if (keep) refocus(pop, keep);
}

// A year box that gets the keyboard back is selected whole, ready to be typed over.
function refocus(root, key) {
  const el = $(`[data-k="${CSS.escape(key)}"]`, root);
  el?.focus({ preventScroll: true });
  if (el?.type === 'number') el.select();
}

function paintSheet(found) {
  if (!sheet.open) return;
  $('.fsheet-show', sheet).textContent = `Show ${films(found)}`;
  if (weighing) return;
  const body = $('.fsheet-body', sheet);
  const top = body.scrollTop;
  const keep = sheet.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  const clear = $('.fsheet-clear', sheet), onClear = document.activeElement === clear;
  body.innerHTML = `<fieldset><legend>Films from</legend>${segmented('house', HOUSES, S.house, 'sheet')}</fieldset>` + (S.view === 'split' ? '' : `<fieldset><legend>Sort</legend>${sortPanel()}${S.sort === 'mix' ? mixPanel('sheet') : ''}</fieldset>`)
    + FACETS.map(f => `<fieldset><legend>${NAMES[f.key] || f.name}</legend>${PANELS[f.key]('sheet')}</fieldset>`).join('');
  syncMix();
  body.scrollTop = top;
  clear.hidden = !anyFilter();
  if (keep) refocus(sheet, keep);
  else if (onClear && clear.hidden) $('.fsheet-x', sheet).focus();
}

// total: films there are to pick from; found: films that pass the filters.
export function paintFilters(total, found = total) {
  paintBar(total);
  paintPop();
  paintSheet(found);
}

const expanded = () => $$('[data-facet]', bar).forEach(b => b.setAttribute('aria-expanded', String(b.dataset.facet === open)));

export function shut() {
  if (!open) return;
  open = '';
  pop.hidden = true;
  $$('[data-facet]', bar).forEach(b => b.setAttribute('aria-expanded', 'false'));
}

function change(e) {
  const t = e.target;
  if (t.dataset.weight) flush();
  else if (t.dataset.count) {
    const i = +t.dataset.count, now = weights()[i];
    if (now) before[i] = now;
    weigh(withWeight(i, t.checked ? before[i] : 0), true);
  } else if (t.dataset.preset) weigh([...PRESETS[t.dataset.preset][1]], true);
  else if (t.dataset.genre) apply({ g: t.checked ? [...S.g, t.dataset.genre] : S.g.filter(x => x !== t.dataset.genre) });
  else if (t.dataset.studio) apply({ studio: t.checked ? [...S.studio, t.dataset.studio] : S.studio.filter(x => x !== t.dataset.studio) });
  else if (t.dataset.seg) apply({ [t.dataset.seg]: ['imdb', 'lb'].includes(t.dataset.seg) ? +t.value : t.value });
  else if (t.name === 'from' || t.name === 'to') {
    const [lo, hi] = DB.years;
    const box = t.closest('.range');
    const a = Math.min(hi, Math.max(lo, +$('[name=from]', box).value || lo));
    const b = Math.min(hi, Math.max(lo, +$('[name=to]', box).value || hi));
    // After the focus has moved on (to the other box, say): applying redraws both.
    setTimeout(() => setYears(Math.min(a, b), Math.max(a, b)));
  }
}

const setYears = (a, b) => apply({ y: a === DB.years[0] && b === DB.years[1] ? null : [a, b] });

function input(e) {
  if (e.target.dataset.weight) return weigh(withWeight(+e.target.dataset.weight, +e.target.value));
  if (e.target.name !== 'studio') return;
  studioQuery = e.target.value;
  $('.studio-list', e.currentTarget).innerHTML = studioList();
}

// Drag across the year bars, or press one.
function histogram(root) {
  let from = null, to = null;
  const yearAt = e => +(document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-year]')?.dataset.year || 0);
  root.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-year]');
    if (!b) return;
    from = to = +b.dataset.year;
    b.releasePointerCapture?.(e.pointerId);
  });
  document.addEventListener('pointermove', e => {
    if (from === null) return;
    const y = yearAt(e);
    if (!y) return;
    to = y;
    $$('[data-year]', root).forEach(b => {
      const on = +b.dataset.year >= Math.min(from, to) && +b.dataset.year <= Math.max(from, to);
      b.classList.toggle('is-on', on);
      b.classList.toggle('is-off', !on);
    });
  });
  document.addEventListener('pointerup', () => {
    if (from === null) return;
    const a = Math.min(from, to), b = Math.max(from, to);
    from = null;
    if (S.y && S.y[0] === a && S.y[1] === b) apply({ y: null });
    else setYears(a, b);
  });
  root.addEventListener('click', e => { // keyboard presses
    const b = e.target.closest('[data-year]');
    if (b && e.detail === 0) setYears(+b.dataset.year, +b.dataset.year);
  });
}

export function initFilters({ onApply, onPick }) {
  apply = onApply;
  pick = onPick;
  bar = $('#bar');
  bar.innerHTML = `<div class="bar-in"><button type="button" class="key" data-facet="mix" data-k="f:mix" aria-haspopup="dialog" aria-expanded="false" title="Set how much each score counts">${icon('mix', 20)}<span class="key-names">${SOURCES.map(s => `<span class="key-${s.key}">${s.name} <b>/${s.scale}</b></span>`).join('')}</span><span class="key-bar">${SOURCES.map(s => `<i class="key-${s.key}"></i>`).join('')}</span></button><div class="bar-tools"></div><div class="bar-end"><label class="sort"><span class="sr">Sort</span><select name="sort">${SORTS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>${icon('down', 14)}</label><button type="button" class="btn pick"></button><p class="count sr" aria-live="polite"></p></div></div><div class="pop" role="dialog" hidden></div>`;
  pop = $('.pop', bar);

  sheet = document.createElement('dialog');
  sheet.id = 'fsheet';
  sheet.setAttribute('aria-label', 'Filters');
  sheet.innerHTML = `<div class="fsheet-top"><button type="button" class="link fsheet-clear">Clear</button><h2>Filters</h2><button type="button" class="ib fsheet-x" aria-label="Close filters">${icon('x', 22)}</button></div><div class="fsheet-body"></div><div class="fsheet-foot"><button type="button" class="btn fsheet-show"></button></div>`;
  document.body.append(sheet);

  bar.addEventListener('click', e => {
    const facet = e.target.closest('[data-facet]');
    if (facet) {
      const key = facet.dataset.facet;
      open = open === key ? '' : key;
      studioQuery = '';
      expanded();
      paintPop();
      if (open && e.detail === 0) $('input,button', pop)?.focus();
      return;
    }
    if (e.target.closest('[data-all]')) {
      studioQuery = '';
      sheet.showModal();
      apply({});
      $('.fsheet-x', sheet).focus();
      return;
    }
    if (e.target.closest('.pick')) return pick();
    const drop = e.target.closest('[data-drop]');
    if (drop) apply({ [drop.dataset.drop]: '' });
    if (e.target.closest('[data-clear]')) apply(CLEAR);
  });
  $('.sort select', bar).addEventListener('change', e => {
    apply({ sort: e.target.value });
    if (e.target.value === 'mix') { open = 'mix'; expanded(); paintPop(); }
  });
  pop.addEventListener('change', change);
  pop.addEventListener('input', input);
  histogram(pop);
  sheet.addEventListener('change', change);
  sheet.addEventListener('input', input);
  histogram(sheet);
  // The button that opened the sheet has been redrawn since.
  sheet.addEventListener('close', () => $('[data-all]', bar).focus({ preventScroll: true }));
  // A popover the keyboard has left is put away, so that nothing is focused under it.
  bar.addEventListener('focusout', e => {
    const to = e.relatedTarget;
    if (open && to && !pop.contains(to) && !to.matches(`[data-facet="${open}"]`)) shut();
  });
  sheet.addEventListener('click', e => {
    if (e.target.closest('.fsheet-clear')) apply(CLEAR);
    else if (e.target.closest('.fsheet-show, .fsheet-x')) sheet.close();
  });
  document.addEventListener('pointerdown', e => {
    if (open && !pop.contains(e.target) && !e.target.closest('[data-facet]')) shut();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && open) {
      const key = open;
      shut();
      $(`[data-facet="${key}"]`, bar)?.focus();
      e.preventDefault();
    }
  });
}
