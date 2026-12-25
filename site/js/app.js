import { DB, load, ordered, filtered } from './data.js';
import { $, $$, icon, DISPLAY } from './ui.js';
import { S, read, href, listKey, CLEAR } from './state.js';
import { initWall, showWall, refreshWall, mark, holdPlace, tileLink, current } from './wall.js';
import { combobox } from './search.js';
import { initFilters, paintFilters, shut } from './filters.js';
import { initFilm, showFilm, hideFilm, setTitle } from './film.js';
import { initSplit, showSplit, markSplit, splitOrder } from './split.js';
import { initKeep } from './keep.js';
import { double } from './bill.js';

const root = document.documentElement;
const phone = matchMedia('(max-width: 699px)');
let wallKey = '', splitKey = '', list = [], lastFilm = '', opener, finder;

// The order the arrows in a film step through: whatever the reader is looking at.
function stepList() {
  return S.view === 'films' ? current() : splitOrder();
}

function render() {
  const split = S.view === 'split';
  const changedView = root.dataset.view !== S.view;
  root.dataset.view = S.view;
  $('h1').textContent = split ? 'Google vs IMDb' : 'Find a film';
  $('#marquee').hidden = split;
  $('#films').hidden = split;
  $('#split').hidden = !split;
  if (changedView) root.classList.toggle('past-marquee', false);
  $$('.views a').forEach(a => {
    if (a.dataset.view === S.view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  const key = listKey();
  list = ordered(S);
  if (!split) {
    $('#empty').hidden = list.length > 0;
    if (key !== wallKey) { wallKey = key; showWall(list, S); }
    else if (changedView) refreshWall();
  } else if (key + S.by !== splitKey) {
    splitKey = key + S.by;
    showSplit(filtered(S));
  }
  paintFilters(split ? list.filter(f => f.gap != null).length : list.length);

  const f = S.f && DB.byId.get(S.f);
  if (f) {
    showFilm(f);
    mark(f.id);
    if (split) markSplit(f.id);
    lastFilm = f.id;
  } else if (hideFilm()) {
    mark('');
    markSplit('');
    if (!split && lastFilm) tileLink(lastFilm)?.focus({ preventScroll: true });
    else if (split && opener?.isConnected) opener.focus({ preventScroll: true });
  }
}

function go(patch, { push = false, state = null } = {}) {
  const url = href(patch);
  if (push) history.pushState(state, '', url);
  else history.replaceState(state ?? history.state, '', url);
  read();
  render();
}

function openFilm(id) {
  holdPlace(id);
  if (S.f) go({ f: id });
  else {
    opener = document.activeElement;
    go({ f: id }, { push: true, state: { layer: true } });
  }
}

function closeFilm() {
  holdPlace(S.f);
  if (history.state?.layer) history.back();
  else go({ f: '' });
}

// A new filter starts its results from the top.
function applyFilter(patch) {
  const top = $('#barmark').offsetTop - (phone.matches ? 0 : $('.head').offsetHeight);
  go(patch);
  if (scrollY > top && Object.keys(patch).some(k => k !== 'by')) scrollTo({ top: Math.max(0, top), behavior: 'instant' });
}

// A random film from those the filters leave, the well-known ones more often.
let lastPick = '';
function pick() {
  const pool = (S.view === 'split' ? list.filter(f => f.gap != null) : list).filter(f => list.length < 2 || f.id !== lastPick);
  if (!pool.length) return;
  const weight = f => Math.sqrt((f.iv || 0) + 100);
  let at = Math.random() * pool.reduce((t, f) => t + weight(f), 0);
  const f = pool.find(x => (at -= weight(x)) <= 0) || pool[pool.length - 1];
  lastPick = f.id;
  openFilm(f.id);
}

const searchHooks = {
  onFilm: id => { closeFinder(); openFilm(id); },
  // A name or a word narrows whichever view is open.
  onPerson: name => { closeFinder(); leaveFilm(); applyFilter({ ...CLEAR, cast: name }); },
  onText: q => { closeFinder(); leaveFilm(); applyFilter({ ...CLEAR, q }); },
};

// Put an open film away before showing a new list.
function leaveFilm() {
  shut();
  if (!S.f) return;
  history.replaceState(null, '', href({ f: '' }));
  read();
  hideFilm();
  mark('');
  lastFilm = '';
}

function openFinder() {
  finder.showModal();
  const input = $('input', finder);
  input.value = '';
  input.focus();
}
function closeFinder() { if (finder.open) finder.close(); }

const field = (name, extra = '') => `<input type="search" name="${name}" placeholder="Title or actor" aria-label="Search by title or actor" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"${extra}>`;

function buildSearch() {
  $('#marquee').innerHTML = `${double()}<div class="seek combo">${icon('search', 30)}${field('seek')}<div class="listbox" hidden></div></div>`;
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
  $('.search-open').addEventListener('click', openFinder);

  // On a phone the field on the page is a door to the full-screen search.
  const big = $('#marquee input');
  const doorway = () => { big.readOnly = phone.matches; };
  phone.addEventListener('change', doorway);
  doorway();
  big.addEventListener('click', () => { if (phone.matches) openFinder(); });
  return big;
}

function wire() {
  const big = buildSearch();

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
      go({ ...CLEAR, view: 'films', sort: 'popular', f: '' }, { push: true });
      scrollTo({ top: 0, behavior: 'instant' });
    }
  });

  addEventListener('popstate', () => { shut(); read(); render(); });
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

async function start() {
  // The wall keeps its own place: the browser's saved offsets are for another width.
  history.scrollRestoration = 'manual';
  read();
  // Lettering is measured before it is set; a face that fails to load only changes the look.
  const faces = Promise.all([DISPLAY, '"Bevan"', '"Archivo Narrow"'].map(f => document.fonts.load(`20px ${f}`))).catch(err => console.warn(err));
  try {
    await load();
    await faces;
  } catch (err) {
    console.warn(err);
    root.classList.add('is-failed');
    $('#failed').hidden = false;
    $('#failed button').addEventListener('click', () => location.reload());
    return;
  }
  initKeep(openFilm);
  read();
  initWall();
  initFilters({ onApply: applyFilter, onPick: pick });
  initSplit({ apply: applyFilter, open: openFilm });
  initFilm({ list: stepList, step: openFilm, close: closeFilm, filter: patch => { leaveFilm(); applyFilter({ ...CLEAR, ...patch, view: 'films' }); } });
  wire();
  $('#empty button').addEventListener('click', () => applyFilter(CLEAR));
  root.classList.add('js');
  render();
}

start();
