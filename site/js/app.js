import { DB, EVEN, HOUSES, load, loadCredits, respell, ordered, filtered } from './data.js';
import { $, $$, icon, DISPLAY } from './ui.js';
import { S, read, href, listKey, CLEAR } from './state.js';
import { initWall, showWall, refreshWall, settle, mark, holdPlace, focusFilm, focusShown, current } from './wall.js';
import { combobox } from './search.js';
import { initFilters, paintFilters, shut } from './filters.js';
import { initFilm, showFilm, hideFilm, setTitle } from './film.js';
import { initSplit, showSplit, markSplit, splitOrder } from './split.js';
import { initKeep, paintPick } from './keep.js';
import { double } from './bill.js';

const root = document.documentElement;
const phone = matchMedia('(max-width: 699px)');
let wallKey = '', splitKey = '', listedKey = '', list = [], lastFilm = '', opener, finder;

// The order the arrows in a film step through: whatever the reader is looking at.
function stepList() {
  return S.view === 'films' ? current() : splitOrder();
}

// Names and studios are in the second data file; a list that turns on them waits for it.
const needsCredits = () => !DB.ready && !!(S.view === 'split' || S.q || S.cast || S.studio.length);

function render() {
  const split = S.view === 'split';
  const changedView = root.dataset.view !== S.view;
  root.dataset.view = S.view;
  $('h1').textContent = split ? 'Google vs IMDb' : 'Find a film';
  $('#marquee').hidden = split;
  $$('.house input').forEach(r => { r.checked = r.value === S.house; });
  $('#films').hidden = split;
  $('#split').hidden = !split;
  if (changedView) root.classList.toggle('past-marquee', false);
  $$('.views a').forEach(a => {
    if (a.dataset.view === S.view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  $('#split').classList.toggle('is-loading', needsCredits());
  if (needsCredits()) {
    loadCredits().then(render, fail);
    return;
  }
  $('#still')?.remove(); // a film page's own text, until the film can open over the wall
  if (DB.ready && respell(S)) history.replaceState(history.state, '', href());

  const key = listKey();
  if (key !== listedKey) { listedKey = key; list = ordered(S); }
  if (!split) {
    $('#empty').hidden = list.length > 0;
    if (key !== wallKey) { wallKey = key; showWall(list, S); }
    else if (changedView) refreshWall();
  } else if (key + S.by !== splitKey) {
    splitKey = key + S.by;
    showSplit(filtered(S));
  }
  paintFilters(split ? list.filter(f => f.gap != null).length : list.length, list.length);
  paintPick();

  const f = S.f && DB.byId.get(S.f);
  if (f) {
    showFilm(f);
    mark(f.id);
    if (split) markSplit(f.id);
    lastFilm = f.id;
  } else {
    const a = document.activeElement;
    const inFilm = a === document.body || !!a.closest('#sheet');
    if (hideFilm()) {
      mark('');
      markSplit('');
      if (inFilm) giveBack();
    }
  }
}

const focusOn = el => el?.focus({ preventScroll: true });

// After a film closes the keyboard goes back to where it came from; on the wall,
// to the film looked at last.
function giveBack() {
  const from = opener;
  opener = null;
  const usable = from && from !== document.body && from.isConnected && from.getClientRects().length > 0;
  if (S.view === 'split') return focusOn(usable ? from : $(`#split [data-id="${lastFilm}"]`) || $('#split .stage'));
  settle();
  if (usable && !$('#wall').contains(from)) focusOn(from);
  else if (!focusFilm(lastFilm, !!from)) focusShown();
}

// A new list replaces whatever was focused: the keyboard moves to its start.
function toResults(pointer) {
  if (S.view !== 'films') focusOn($('#bar .token') || $('#bar .facet.is-on'));
  else if (pointer && list.length) focusOn($('#films'));
  else if (list.length) focusFilm(list[0].id, true);
  else focusOn($('#empty button'));
}
// Once the list is there; a failure to get it is reported by render().
const thenResults = pointer => loadCredits().then(() => toResults(pointer), () => {});

function go(patch, { push = false, state = null } = {}) {
  const url = href(patch);
  if (push) {
    history.replaceState({ ...history.state, y: scrollY }, ''); // Back returns to this place
    history.pushState(state, '', url);
  } else history.replaceState(state ?? history.state, '', url);
  read();
  render();
}

function openFilm(id, from = document.activeElement) {
  holdPlace(id);
  if (S.f) go({ f: id });
  else {
    opener = from;
    go({ f: id }, { push: true, state: { layer: true, from: href({ f: '' }) } });
  }
}

// Back, while the entry underneath still shows this list; once the list has been
// filtered or sorted under the film, what is on screen takes the film's entry.
function closeFilm() {
  holdPlace(S.f);
  if (history.state?.layer && history.state.from === href({ f: '' })) history.back();
  else go({ f: '' }, { state: {} });
}

// A new filter starts its results from the top.
function toTop() {
  const top = $('#barmark').offsetTop - (phone.matches ? 0 : $('.head').offsetHeight);
  if (scrollY > top) scrollTo({ top: Math.max(0, top), behavior: 'instant' });
}
function applyFilter(patch) {
  go(patch);
  if (Object.keys(patch).some(k => k !== 'by')) toTop();
}

// A genre, name or studio chosen inside a film is a step of its own: Back returns
// to the film.
function filterFromFilm(patch) {
  shut();
  opener = null;
  lastFilm = '';
  hideFilm();
  mark('');
  markSplit('');
  go({ ...CLEAR, ...patch, view: 'films', f: '' }, { push: true, state: {} });
  toTop();
  thenResults();
}

// A random film from those the filters leave, the well-known ones more often.
let lastPick = '';
function pick() {
  const base = S.view === 'split' ? list.filter(f => f.gap != null) : list;
  const pool = base.length > 1 ? base.filter(f => f.id !== (S.f || lastPick)) : base;
  if (!pool.length) return;
  const weight = f => Math.sqrt((f.iv || 0) + 100);
  let at = Math.random() * pool.reduce((t, f) => t + weight(f), 0);
  const f = pool.find(x => (at -= weight(x)) <= 0) || pool[pool.length - 1];
  lastPick = f.id;
  openFilm(f.id);
}

const searchHooks = {
  onFilm: (id, input) => {
    closeFinder();
    openFilm(id, finder.contains(input) ? document.activeElement : input);
  },
  // A name or a word narrows whichever view is open.
  onPerson: (name, pointer) => { closeFinder(); leaveFilm(); applyFilter({ ...CLEAR, cast: name }); thenResults(pointer); },
  onText: q => { closeFinder(); leaveFilm(); applyFilter({ ...CLEAR, q }); thenResults(); },
};

// Put an open film away before showing a new list.
function leaveFilm() {
  shut();
  if (!S.f) return;
  history.replaceState(null, '', href({ f: '' }));
  read();
  hideFilm();
  mark('');
  markSplit('');
  lastFilm = '';
}

function openFinder(typed = '') {
  finder.showModal();
  const input = $('input', finder);
  input.value = typed;
  input.focus();
  if (typed) input.dispatchEvent(new Event('input'));
}
function closeFinder() { if (finder.open) finder.close(); }

const field = (name, extra = '') => `<input type="search" name="${name}" placeholder="Title or actor" aria-label="Search by title or actor" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"${extra}>`;

function buildSearch() {
  $('#marquee').innerHTML = `${double()}<div class="ask"><div class="house" role="radiogroup" aria-label="Which films">${HOUSES.map(([v, t]) => `<label><input type="radio" name="house" value="${v}"><span>${t}</span></label>`).join('')}</div><div class="seek combo">${icon('search', 30)}${field('seek')}<div class="listbox" hidden></div></div></div>`;
  $('.house').addEventListener('change', e => applyFilter({ house: e.target.value }));
  $('.head-end').innerHTML = `<div class="combo head-search">${field('head')}<div class="listbox" hidden></div></div><button type="button" class="ib search-open" aria-label="Search">${icon('search', 22)}</button>`;
  finder = document.createElement('dialog');
  finder.id = 'finder';
  finder.setAttribute('aria-label', 'Search');
  finder.innerHTML = `<div class="finder-top">${field('finder')}<button type="button" class="ib finder-x" aria-label="Close search">${icon('x', 22)}</button></div><div class="listbox" hidden></div>`;
  document.body.append(finder);

  combobox($('#marquee .seek'), searchHooks);
  combobox($('.head-search'), searchHooks);
  const phoneBox = combobox(finder, { ...searchHooks, inline: true });
  finder.addEventListener('close', () => phoneBox.reset());
  $('.finder-x', finder).addEventListener('click', closeFinder);
  $('.search-open').addEventListener('click', () => openFinder());

  // On a phone the field on the page is a door to the full-screen search.
  const big = $('#marquee input');
  const doorway = () => { big.readOnly = phone.matches; };
  phone.addEventListener('change', doorway);
  doorway();
  big.addEventListener('click', () => { if (phone.matches) openFinder(); });
  big.addEventListener('keydown', e => {
    if (!phone.matches || e.ctrlKey || e.metaKey || e.altKey) return;
    const typed = e.key.length === 1 && e.key !== ' ' && e.key !== '/' ? e.key : '';
    if (!typed && !['Enter', ' ', '/', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    openFinder(typed);
  });
  return big;
}

// Tab order follows the screen: on a phone the wordmark leads the masthead and the
// search field sits above the double bill; on wider screens both come second.
function arrange() {
  const head = $('.head'), views = $('.views'), mark = $('.wordmark'), top = $('#marquee'), ask = $('.ask');
  if (phone.matches) { head.prepend(mark, views); top.prepend(ask); }
  else { head.prepend(views, mark); top.append(ask); }
}

function wire() {
  const big = buildSearch();
  arrange();
  phone.addEventListener('change', arrange);

  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const a = e.target.closest('a');
    if (!a) return;
    if ('open' in a.dataset) {
      e.preventDefault();
      openFilm(a.dataset.id);
    } else if (a.dataset.view) {
      e.preventDefault();
      shut();
      const view = a.dataset.view;
      if (view !== S.view || S.f) go({ view, f: '' }, { push: true });
      scrollTo({ top: 0, behavior: 'instant' });
    } else if (a.matches('.wordmark')) {
      e.preventDefault();
      shut();
      go({ ...CLEAR, view: 'films', sort: 'popular', w: EVEN, f: '' }, { push: true });
      scrollTo({ top: 0, behavior: 'instant' });
    }
  });

  addEventListener('popstate', () => {
    const was = S.view;
    shut();
    read();
    render();
    // Another view, or a film that was left for a list: back to where it was.
    if ((S.view !== was || S.f) && history.state?.y != null) {
      settle();
      scrollTo({ top: history.state.y, behavior: 'instant' });
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.target.matches('input, select, textarea')) return;
    e.preventDefault();
    if (phone.matches) openFinder();
    else if (S.view === 'films' && !root.classList.contains('past-marquee')) big.focus();
    else $('.head-search input').focus();
  });

  // Past the search field, the header offers it again.
  let y = scrollY, waiting = false;
  const onScroll = () => {
    waiting = false;
    const now = scrollY;
    root.classList.toggle('past-marquee', S.view === 'films' && $('#barmark').offsetTop - now < 70);
    // Phones: the masthead steps aside on the way down and returns on the way up.
    if (Math.abs(now - y) > 8) {
      root.classList.toggle('head-away', now > y && now > 240);
      y = now;
    }
  };
  addEventListener('scroll', () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(onScroll);
  }, { passive: true });

  let width = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth === width) return;
    width = innerWidth;
    const f = S.f && DB.byId.get(S.f);
    if (f) setTitle(f);
  });
}

// The data did not arrive: say so, and offer to try again.
function fail(err) {
  console.warn(err);
  $$('dialog[open]').forEach(d => d.close());
  root.classList.remove('has-sheet', 'has-modal');
  root.classList.add('is-failed');
  $('#films').hidden = false;
  $('#split').hidden = true;
  $('#empty').hidden = true;
  $('#failed').hidden = false;
  $('#failed button').onclick = () => location.reload();
}

async function start() {
  // The wall keeps its own place: the browser's saved offsets are for another width.
  history.scrollRestoration = 'manual';
  read();
  // Lettering is measured before it is set; a face that fails to load only changes the look.
  const faces = Promise.all([DISPLAY, '"Bevan"', '"Archivo Narrow"'].map(f => document.fonts.load(`20px ${f}`))).catch(err => console.warn(err));
  try {
    const films = load();
    if (needsCredits()) loadCredits().catch(() => {}); // side by side; render() reports it
    await films;
    await faces;
  } catch (err) {
    fail(err);
    return;
  }
  initKeep(openFilm);
  read();
  initWall();
  initFilters({ onApply: applyFilter, onPick: pick });
  initSplit({ apply: applyFilter, open: openFilm, films: () => { go({ view: 'films' }, { push: true }); scrollTo({ top: 0, behavior: 'instant' }); toResults(); } });
  initFilm({ list: stepList, step: openFilm, close: closeFilm, filter: filterFromFilm });
  wire();
  $('#empty button').addEventListener('click', () => { applyFilter(CLEAR); thenResults(); });
  root.classList.add('js');
  render();
  // The rest of the data follows the first screen; then whatever was waiting is filled in.
  loadCredits().then(render, fail);
}

start();
