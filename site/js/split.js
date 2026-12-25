// Google vs IMDb: a scoreline, the histogram, each side's champions, and who leans which way.
import { DB, filtered, slug, LENGTHS, HOUSES } from './data.js';
import { $, $$, esc, nf, art, icon, share, films as plural, filmUrl } from './ui.js';
import { S, CLEAR, href } from './state.js';
import { createChart, sideOf, pair, spoken } from './chart.js';

// A champion needs a real audience on both sides.
const eligible = f => f.iv >= 5000 && f.gv >= 100;
const PRESETS = [
  { name: 'Every film', patch: {} },
  { name: 'A24', patch: { studio: ['A24'] } },
  { name: 'Family', patch: { g: ['family'] } },
  { name: 'Horror', patch: { g: ['horror'] } },
  { name: 'Adam Driver', patch: { cast: 'Adam Driver' } },
  { name: 'Tyler Perry', patch: { cast: 'Tyler Perry' } },
];
// What makes a group, as against the filters that narrow every group.
const NO_GROUP = { q: '', cast: '', g: [], studio: [] };
const LEADS = 9; // rows from each end of a ranking

const KINDS = [
  { key: '', name: 'Genres', floor: 30, names: f => f.g, patch: n => ({ g: [slug(n)] }) },
  { key: 'studios', name: 'Studios', floor: 30, names: f => f.s, patch: n => ({ studio: [n] }) },
  // An actor is ranked for leading parts; the count is every film, as the filter would show.
  { key: 'actors', name: 'Actors', floor: 12, names: f => f.c, billed: f => f.c.slice(0, 8), patch: n => ({ cast: n }) },
];

let root, chart, apply, set = [], champs = { i: [], g: [] }, shown = 5, filmsKey = '', leanKey = '';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isNow = want => Object.entries(want).every(([k, v]) => same(S[k], v));

function tally(list) {
  const t = { i: 0, a: 0, g: 0 };
  for (const f of list) t[sideOf(f)]++;
  return t;
}

function title() {
  const parts = [];
  if (S.house) parts.push(HOUSES.find(([k]) => k === S.house)[1]);
  if (S.q) parts.push(`“${S.q}”`);
  if (S.cast) parts.push(S.cast);
  parts.push(...S.studio);
  parts.push(...S.g.map(v => DB.genres.find(x => slug(x) === v) || v));
  if (S.y) parts.push(S.y[0] === S.y[1] ? `${S.y[0]}` : `${S.y[0]} to ${S.y[1]}`);
  if (S.len) parts.push(LENGTHS.find(([k]) => k === S.len)[1]);
  if (S.imdb) parts.push(`IMDb ${S.imdb}+`);
  if (S.lb) parts.push(`Letterboxd ${S.lb}+`);
  if (S.gr) parts.push(S.gr === 'rated' ? 'Google rated' : `Google ${S.gr}+`);
  return parts.join(', ') || 'Every film';
}

const shareBar = (t, n) => `<span class="mini" aria-hidden="true"><i class="m-i" style="flex:${t.i / n}"></i><i class="m-a" style="flex:${t.a / n}"></i><i class="m-g" style="flex:${t.g / n}"></i></span>`;

function buildPresets() {
  return PRESETS.map((p, i) => {
    const list = DB.both.filter(f => Object.entries(p.patch).every(([k, v]) => (k === 'studio' ? f.s.includes(v[0]) : k === 'g' ? f.g.some(g => slug(g) === v[0]) : f.c.includes(v))));
    return `<li><button type="button" class="preset" data-preset="${i}" aria-pressed="false">${esc(p.name)}${shareBar(tally(list), list.length || 1)}</button></li>`;
  }).join('');
}

function paintScore() {
  const t = tally(set);
  $('.side-i b', root).textContent = nf(t.i);
  $('.side-g b', root).textContent = nf(t.g);
  $('.agreed b', root).textContent = nf(t.a);
  const h = $('.score h2', root), text = title();
  h.textContent = text;
  $('.score', root).setAttribute('aria-label', text);
  h.classList.toggle('is-long', text.length > 14);
  h.classList.toggle('is-longer', text.length > 30);
  $$('.preset', root).forEach((b, i) => b.setAttribute('aria-pressed', String(isNow({ ...NO_GROUP, ...PRESETS[i].patch }))));
  // A pressed group already names what is shown, unless years, length or a score narrow it.
  h.classList.toggle('sr', !!$('.preset[aria-pressed="true"]', root) && !(S.house || S.y || S.len || S.imdb || S.lb || S.gr));
}

function champion(f, lead) {
  return `<li><a class="champ${lead ? ' is-lead' : ''}" href="${filmUrl(f.id)}" data-open data-id="${f.id}" aria-label="${esc(spoken(f))}"><span class="champ-art">${art(f)}</span><span class="champ-title">${esc(f.t)} <small>${f.y}</small></span>${pair(f)}</a></li>`;
}

function paintChampions() {
  const bills = set.length && chart.mode() === 'bills'; // a handful is already on show
  let more = false, sides = 0;
  for (const side of ['i', 'g']) {
    const box = $(`.corner-${side}`, root), list = bills ? [] : champs[side];
    box.hidden = !list.length;
    if (list.length) sides++;
    if (list.length > shown) more = true;
    $('ol', box).innerHTML = list.slice(0, shown).map((f, i) => champion(f, i === 0)).join('');
  }
  $('.duel', root).hidden = !sides;
  $('.duel', root).classList.toggle('is-solo', sides === 1);
  $('.duel-more', root).hidden = !more;
}

function rankings(kind) {
  const pool = filtered({ ...S, ...NO_GROUP }).filter(f => f.gap != null);
  // A narrower pool asks for fewer films of each.
  const floor = Math.max(4, Math.round(kind.floor * Math.min(1, pool.length / DB.both.length)));
  const by = new Map(), billed = new Map();
  for (const f of pool) {
    for (const n of kind.names(f)) {
      let r = by.get(n);
      if (!r) by.set(n, r = { name: n, n: 0, i: 0, a: 0, g: 0, sum: 0 });
      r.n++;
      r[sideOf(f)]++;
      r.sum += f.gap;
    }
    if (kind.billed) for (const n of kind.billed(f)) billed.set(n, (billed.get(n) || 0) + 1);
  }
  const rows = [...by.values()].filter(r => (kind.billed ? billed.get(r.name) || 0 : r.n) >= floor);
  rows.forEach(r => { r.lean = (r.g - r.i) / r.n; });
  rows.sort((a, b) => a.lean - b.lean || a.sum / a.n - b.sum / b.n);
  const each = kind.key ? LEADS : Math.ceil(rows.length / 2);
  const left = rows.slice(0, Math.min(each, Math.ceil(rows.length / 2)));
  const right = rows.slice(Math.max(left.length, rows.length - each)).reverse();
  return { left, right };
}

function paintLeans() {
  const kind = KINDS.find(k => k.key === S.by) || KINDS[0];
  $$('.kinds input', root).forEach(i => { i.checked = i.value === kind.key; });
  const { left, right } = rankings(kind);
  const all = [...left, ...right];
  // Each bar is centred on its agreed films; one scale serves every row.
  const west = Math.max(0.5, ...all.map(r => (r.i + r.a / 2) / r.n));
  const east = Math.max(0.5, ...all.map(r => (r.g + r.a / 2) / r.n));
  const span = west + east;
  const row = r => {
    const patch = kind.patch(r.name);
    const on = isNow({ ...NO_GROUP, ...patch });
    const x = ((west - (r.i + r.a / 2) / r.n) / span) * 100;
    const w = k => (r[k] / r.n / span) * 100;
    return `<li><button type="button" class="lean" data-lean="${esc(r.name)}" aria-pressed="${on}" aria-label="${esc(`${r.name}, ${plural(r.n)}: IMDb liked ${r.i} more, ${r.a} agreed, Google liked ${r.g} more`)}">
<span class="lean-name">${esc(r.name)} <small>${nf(r.n)}</small></span><span class="likert" aria-hidden="true"><span class="bars"><b class="lk-i" style="right:${(100 - x).toFixed(2)}%">${r.i}</b><i class="m-i" style="left:${x.toFixed(2)}%;width:${w('i').toFixed(2)}%"></i><i class="m-a" style="left:${(x + w('i')).toFixed(2)}%;width:${w('a').toFixed(2)}%"></i><i class="m-g" style="left:${(x + w('i') + w('a')).toFixed(2)}%;width:${w('g').toFixed(2)}%"></i><b class="lk-g" style="left:${(x + w('i') + w('a') + w('g')).toFixed(2)}%">${r.g}</b></span></span></button></li>`;
  };
  const focused = document.activeElement?.dataset?.lean;
  $('.lean-cols', root).innerHTML = all.length
    ? `<ol aria-label="Leaning to IMDb">${left.map(row).join('')}</ol><ol aria-label="Leaning to Google">${right.map(row).join('')}</ol>`
    : '<p class="lean-none">0</p>';
  if (focused) $(`[data-lean="${CSS.escape(focused)}"]`, root)?.focus({ preventScroll: true });
}

export function showSplit(list) {
  const presets = $('.presets', root);
  if (!presets.childElementCount) presets.innerHTML = buildPresets(); // needs cast and studios
  set = list.filter(f => f.gap != null);
  const key = set.map(f => f.n).join(',') + '|' + title();
  const narrowing = JSON.stringify([S.house, S.y, S.len, S.imdb, S.lb, S.gr, S.by, S.cast, S.g, S.studio, S.q]);
  $('.split-none', root).hidden = set.length > 0;
  $('.split-body', root).hidden = !set.length;
  // Films there may be, only none with a Google score to set against IMDb's.
  $('.split-none .nothing-head', root).textContent = list.length ? 'No Google scores' : '0 films';
  const see = $('[data-see]', root);
  see.hidden = !list.length;
  see.textContent = `See ${plural(list.length)}`;
  if (!set.length) { filmsKey = leanKey = ''; chart.show([]); return; }
  if (key !== filmsKey) {
    filmsKey = key;
    shown = 5;
    const strong = set.filter(eligible);
    champs = {
      i: strong.filter(f => sideOf(f) === 'i').sort((a, b) => a.gap - b.gap || a.n - b.n),
      g: strong.filter(f => sideOf(f) === 'g').sort((a, b) => b.gap - a.gap || a.n - b.n),
    };
    paintScore();
    chart.show(set);
    paintChampions();
  }
  if (narrowing !== leanKey) { leanKey = narrowing; paintLeans(); }
}

export const markSplit = id => chart.mark(id);
export const splitOrder = () => chart.order();

export function initSplit(hooks) {
  apply = hooks.apply;
  root = $('#split');
  root.innerHTML = `<div class="split-none" hidden><p class="nothing-head"></p><button type="button" class="btn" data-see></button> <button type="button" class="btn btn-frame" data-clear>Clear</button></div>
<div class="split-body">
<ul class="presets" aria-label="Groups"></ul>
<div class="score" role="group" tabindex="-1">
<p class="side side-i"><b></b><span>IMDb liked it more</span></p>
<div class="score-mid"><h2></h2><p class="agreed"><span><b></b> agreed</span><button type="button" class="share-split">${icon('share', 16)}<span>Share</span></button></p></div>
<p class="side side-g"><b></b><span>Google liked it more</span></p>
</div>
<div class="histogram"></div>
<div class="duel">
<section class="corner corner-i" aria-labelledby="ch-i"><h2 id="ch-i">IMDb’s champions</h2><ol></ol></section>
<section class="corner corner-g" aria-labelledby="ch-g"><h2 id="ch-g">Google’s champions</h2><ol></ol></section>
<button type="button" class="btn btn-frame duel-more">More</button>
</div>
<section class="who-leans" aria-labelledby="who-h">
<div class="who-head"><h2 id="who-h">Who leans which way</h2><div class="seg kinds" role="radiogroup" aria-label="Compare">${KINDS.map(k => `<label><input type="radio" name="kind" value="${k.key}"><span>${k.name}</span></label>`).join('')}</div></div>
<div class="lean-cols"></div>
</section>
</div>`;
  chart = createChart($('.histogram', root), { onOpen: hooks.open });

  root.addEventListener('click', e => {
    const preset = e.target.closest('[data-preset]');
    if (preset) return apply({ ...NO_GROUP, ...PRESETS[+preset.dataset.preset].patch });
    const lean = e.target.closest('[data-lean]');
    if (lean) {
      const kind = KINDS.find(k => k.key === S.by) || KINDS[0];
      const on = lean.getAttribute('aria-pressed') === 'true';
      apply({ ...NO_GROUP, ...(on ? {} : kind.patch(lean.dataset.lean)) });
      // From the keyboard, follow the page up to the result it changed.
      if (e.detail === 0 && set.length) $('.score', root).focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('.share-split')) return share(location.origin + href({ f: '' }), `Google vs IMDb: ${title()}`);
    if (e.target.closest('.duel-more')) {
      const had = shown;
      shown += 6;
      paintChampions();
      // The button has run out: the keyboard goes to the first of the new rows.
      if ($('.duel-more', root).hidden) $$('.corner:not([hidden])', root).map(c => $$('.champ', c)[had]).find(Boolean)?.focus();
      return;
    }
    if (e.target.closest('[data-see]')) return hooks.films();
    if (e.target.closest('[data-clear]')) {
      apply(CLEAR);
      $('.preset[aria-pressed="true"]', root)?.focus({ preventScroll: true });
    }
  });
  $('.kinds', root).addEventListener('change', e => apply({ by: e.target.value }));
}
