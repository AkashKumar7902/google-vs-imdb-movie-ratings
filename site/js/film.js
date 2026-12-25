// One film: a side bill on wide screens, the whole screen on a phone.
import { DB, about, rankOf, slug, loadCredits } from './data.js';
import { $, $$, esc, nf, one, above, icon, art, fitted, share, filmUrl } from './ui.js';
import { keepWide } from './keep.js';
import { offerTrailer, closeTrailer } from './trailer.js';

let sheet, body, hooks, shownId = '';
const wide = matchMedia('(min-width: 900px)');
const homeTitle = () => `Google vs IMDb movie ratings: ${nf(DB.films.length)} films, ${DB.years.join(' to ')}`;
const filmTitle = f => {
  const who = [f.gr != null && 'Google', f.ir != null && 'IMDb', f.lr != null && 'Letterboxd'].filter(Boolean);
  const listed = [who.slice(0, -1).join(', '), who.at(-1)].filter(Boolean).join(' and ');
  return who.length ? `${f.t} (${f.y}): ${listed} rating${who.length > 1 ? 's' : ''}` : `${f.t} (${f.y}) | Google vs IMDb movie ratings`;
};

const runtime = m => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

// One block per audience. The meter shows where the score ranks among films that
// have both, which is what makes the two comparable.
function verdict(f) {
  const block = (cls, name, value, scale, pct, count) => {
    const over = above(pct);
    return `<div class="vb ${cls}" role="group" aria-label="${name} ${one(value)} out of ${scale}${count ? ', ' + count : ''}, above ${over}% of films"><p class="vb-name">${name}</p><p class="vb-num"><b>${one(value)}</b><span>/${scale}</span></p>${count ? `<p class="vb-count">${count}</p>` : ''}<span class="vb-meter" aria-hidden="true"><i style="left:${over}%"></i></span><p class="vb-rank" aria-hidden="true">Above ${over}% of films</p></div>`;
  };
  const out = [];
  if (f.ir != null) out.push(block('vb-i', 'IMDb', f.ir, 10, f.ip ?? rankOf(DB.sortedIr, f.ir), f.iv != null ? `${nf(f.iv)} votes` : ''));
  if (f.lr != null) out.push(block('vb-l', 'Letterboxd', f.lr, 5, rankOf(DB.sortedLr, f.lr), `${nf(f.lv)} ratings`));
  if (f.gr != null) out.push(block('vb-g', 'Google', f.gr, 5, f.gp ?? rankOf(DB.sortedGr, f.gr), f.gv != null ? `${nf(f.gv)} ratings` : ''));
  return out.length ? `<div class="verdict${['', ' is-one', '', ' is-three'][out.length]}">${out.join('')}</div>` : '';
}

const chips = (names, attr) => names.map(n => `<li><button type="button" class="link" data-${attr}="${esc(n)}">${esc(n)}</button></li>`).join('');

function people(f) {
  const CUT = 8;
  const cast = f.c.length
    ? `<div class="who"><h3>Cast</h3><ul class="names${f.c.length > CUT + 2 ? ' is-cut' : ''}">${chips(f.c, 'person')}${f.c.length > CUT + 2 ? `<li class="names-more"><button type="button" class="link" data-allcast>${f.c.length - CUT} more</button></li>` : ''}</ul></div>` : '';
  const studios = f.s.length ? `<div class="who"><h3>${f.s.length > 1 ? 'Studios' : 'Studio'}</h3><ul class="names">${chips(f.s, 'studio')}</ul></div>` : '';
  return cast + studios;
}

function html(f) {
  return `<div class="film-lead">
<div class="film-poster">${art(f, { eager: true })}</div>
<div class="film-facts">
<h2 class="film-title" id="film-title" aria-label="${esc(f.t)}"></h2>
<p class="film-ot" hidden></p>
<p class="film-when"><span class="film-year">${f.y}</span>${f.rt ? `<span class="film-rt">${runtime(f.rt)}</span>` : ''}</p>
${f.g.length ? `<ul class="film-genres">${f.g.map(g => `<li><button type="button" class="link" data-genre="${slug(g)}">${g}</button></li>`).join('')}</ul>` : ''}
</div></div>
${verdict(f)}
<div class="film-about"><p class="summary is-loading" aria-busy="true"></p></div>
<div class="film-people">${DB.ready ? people(f) : ''}</div>
<p class="film-links"><a class="link" data-wiki hidden target="_blank" rel="noopener">Wikipedia</a><a class="link" href="https://www.imdb.com/title/${encodeURIComponent(f.id)}/" target="_blank" rel="noopener">IMDb page</a><a class="link" data-lb hidden target="_blank" rel="noopener">Letterboxd page</a></p>
<p class="film-date">${f.b && f.gr == null ? 'IMDb score from December 2026.' : 'IMDb and Google scores from January 2025.'}${f.lr == null ? '' : ' Letterboxd scores from August 2026, collected by <a href="https://huggingface.co/datasets/titouann/letterboxd-140M-movies-ratings-2026" target="_blank" rel="noopener">Titouan Mokrani</a>.'}</p>`;
}

// The text shown starts with the story (a.x); the whole of it (a.a), where that is
// more, is one tap away.
let story = {};

async function summary(f) {
  const box = $('.film-about', body);
  try {
    const a = await about(f);
    if (shownId !== f.id) return;
    if (a?.ot) { const ot = $('.film-ot', body); ot.textContent = a.ot; ot.hidden = false; }
    if (a?.w) { const w = $('[data-wiki]', body); w.href = 'https://en.wikipedia.org/wiki/' + a.w; w.hidden = false; }
    if (a?.l) { const l = $('[data-lb]', body); l.href = `https://letterboxd.com/film/${encodeURIComponent(a.l)}/`; l.hidden = false; }
    if (a?.v) offerTrailer($('.film-poster', body), a.v, f.t);
    story = { x: a?.x || '', all: a?.a || a?.x || '' };
    if (!story.x) { box.remove(); return; }
    box.innerHTML = `<p class="summary is-clamped" tabindex="-1">${esc(story.x)}</p>`;
    const p = box.firstElementChild;
    if (story.all !== story.x || p.scrollHeight > p.clientHeight + 4) box.insertAdjacentHTML('beforeend', `<button type="button" class="link summary-more" aria-expanded="false">More</button>`);
  } catch {
    if (shownId !== f.id) return;
    box.innerHTML = '<p class="summary" tabindex="-1">The summary did not load. <button type="button" class="link" data-retry>Try again</button></p>';
  }
}

function unfold(button) {
  const p = $('.summary', body);
  const open = button.getAttribute('aria-expanded') !== 'true';
  p.textContent = open ? story.all : story.x;
  p.classList.toggle('is-clamped', !open);
  button.textContent = open ? 'Less' : 'More';
  button.setAttribute('aria-expanded', String(open));
}

export function setTitle(f) {
  const h = $('.film-title', body);
  if (h?.clientWidth) h.innerHTML = fitted(f.t, h.clientWidth, { min: f.t.length > 40 ? 28 : 42, max: 72 });
}

function stepState(f) {
  const list = hooks.list();
  const i = list.findIndex(x => x.id === f.id);
  const back = sheet.querySelector('[data-step="-1"]'), on = sheet.querySelector('[data-step="1"]');
  // A film from outside the list on screen has no neighbours to step to.
  back.classList.toggle('is-out', i < 0);
  on.classList.toggle('is-out', i < 0);
  // Not `disabled`, which would drop the keyboard out of the film at either end.
  back.setAttribute('aria-disabled', String(i <= 0));
  on.setAttribute('aria-disabled', String(i < 0 || i >= list.length - 1));
}

export function showFilm(f) {
  const wasOpen = sheet.open;
  if (wasOpen && shownId === f.id) { stepState(f); return; }
  closeTrailer();
  shownId = f.id;
  if (!wasOpen) {
    if (wide.matches) sheet.show(); else sheet.showModal();
    document.documentElement.classList.add('has-sheet');
    document.documentElement.classList.toggle('has-modal', !wide.matches);
  }
  const onKeep = !!document.activeElement.closest('.sheet-keep'), inBody = body.contains(document.activeElement);
  $('.sheet-keep', sheet).innerHTML = keepWide(f);
  body.innerHTML = html(f);
  if (onKeep) $('.keep-wide', sheet).focus();
  else if (inBody) sheet.focus({ preventScroll: true });
  if (!DB.ready) loadCredits().then(() => { if (shownId === f.id) $('.film-people', body).innerHTML = people(f); }, () => {});
  body.scrollTop = 0;
  setTitle(f);
  stepState(f);
  summary(f);
  document.title = filmTitle(f);
  if (!wasOpen) sheet.focus({ preventScroll: true });
}

export function hideFilm() {
  document.title = homeTitle();
  closeTrailer();
  if (!sheet.open) return false;
  sheet.close();
  shownId = '';
  document.documentElement.classList.remove('has-sheet', 'has-modal');
  return true;
}

export function initFilm(h) {
  hooks = h;
  sheet = document.createElement('dialog');
  sheet.id = 'sheet';
  sheet.tabIndex = -1;
  sheet.setAttribute('aria-labelledby', 'film-title');
  sheet.innerHTML = `<div class="sheet-top"><button type="button" class="ib" data-step="-1" aria-label="Previous film">${icon('left')}</button><button type="button" class="ib" data-step="1" aria-label="Next film">${icon('right')}</button><span class="sheet-keep"></span><button type="button" class="ib" data-share aria-label="Share this film" title="Share">${icon('share')}</button><button type="button" class="ib" data-close aria-label="Close">${icon('x')}</button></div><div class="sheet-body"></div>`;
  document.body.append(sheet);
  body = $('.sheet-body', sheet);

  const step = d => {
    const list = hooks.list();
    const i = list.findIndex(x => x.id === shownId);
    const next = i < 0 ? null : list[i + d];
    if (next) hooks.step(next.id);
  };

  sheet.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.step) step(+t.dataset.step);
    else if ('close' in t.dataset) hooks.close();
    else if ('share' in t.dataset) {
      const f = DB.byId.get(shownId);
      share(location.origin + filmUrl(f.id), `${f.t} (${f.y})`);
    } else if (t.dataset.genre) hooks.filter({ g: [t.dataset.genre] });
    else if (t.dataset.person) hooks.filter({ cast: t.dataset.person });
    else if (t.dataset.studio) hooks.filter({ studio: [t.dataset.studio] });
    else if ('allcast' in t.dataset) {
      const names = t.closest('.names');
      names.classList.remove('is-cut');
      t.parentElement.remove();
      $$('button', names)[8]?.focus();
    } else if ('retry' in t.dataset) {
      summary(DB.byId.get(shownId)).then(() => ($('.film-about [data-retry], .film-about .summary', body) || sheet).focus({ preventScroll: true }));
    } else if (t.classList.contains('summary-more')) unfold(t);
  });
  sheet.addEventListener('cancel', e => { e.preventDefault(); hooks.close(); });
  document.addEventListener('keydown', e => {
    if (!sheet.open || e.defaultPrevented || e.target.matches('input, select, textarea')) return;
    // A dialog over the film (filters, search) keeps its own keys.
    const over = e.target.closest('dialog') || $('dialog:modal');
    if (over && over !== sheet) return;
    if (e.key === 'Escape') { e.preventDefault(); hooks.close(); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && sheet.contains(e.target)) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); }
  });
  // Pull down from the top to put it away.
  let y0 = null;
  sheet.addEventListener('touchstart', e => { y0 = !wide.matches && body.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  sheet.addEventListener('touchend', e => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 110 && body.scrollTop <= 0) hooks.close(); y0 = null; }, { passive: true });
  wide.addEventListener('change', () => {
    if (!sheet.open) return;
    const f = DB.byId.get(shownId);
    hideFilm();
    showFilm(f);
  });
}
