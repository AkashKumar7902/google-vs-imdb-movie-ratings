// One film: a side bill on wide screens, the whole screen on a phone.
import { DB, about, rankOf, slug } from './data.js';
import { $, esc, nf, one, icon, art, fitted, share, filmUrl } from './ui.js';
import { keepWide } from './keep.js';

let sheet, body, hooks, shownId = '';
const wide = matchMedia('(min-width: 900px)');
const HOME_TITLE = 'Google vs IMDb movie ratings: 6,360 films, 2000 to 2024';
const filmTitle = f => {
  const who = [f.gr != null && 'Google', f.ir != null && 'IMDb'].filter(Boolean);
  return who.length ? `${f.t} (${f.y}): ${who.join(' and ')} rating${who.length > 1 ? 's' : ''}` : `${f.t} (${f.y}) | Google vs IMDb movie ratings`;
};

const runtime = m => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

// One block per audience. The meter shows where the score ranks among films that
// have both, which is what makes the two comparable.
function verdict(f) {
  const block = (cls, name, value, scale, pct, count) =>
    `<div class="vb ${cls}" role="group" aria-label="${name} ${one(value)} out of ${scale}${count ? ', ' + count : ''}"><p class="vb-name">${name}</p><p class="vb-num"><b>${one(value)}</b><span>/${scale}</span></p>${count ? `<p class="vb-count">${count}</p>` : ''}<span class="vb-meter" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span></div>`;
  const out = [];
  if (f.ir != null) out.push(block('vb-i', 'IMDb', f.ir, 10, f.ip ?? rankOf(DB.sortedIr, f.ir), f.iv != null ? `${nf(f.iv)} votes` : ''));
  if (f.gr != null) out.push(block('vb-g', 'Google', f.gr, 5, f.gp ?? rankOf(DB.sortedGr, f.gr), f.gv != null ? `${nf(f.gv)} ratings` : ''));
  return out.length ? `<div class="verdict${out.length === 1 ? ' is-one' : ''}">${out.join('')}</div>` : '';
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
${people(f)}
<p class="film-links"><a class="link" data-wiki hidden target="_blank" rel="noopener">Wikipedia</a><a class="link" href="https://www.imdb.com/title/${encodeURIComponent(f.id)}/" target="_blank" rel="noopener">IMDb page</a><span class="film-date">Jan 2025</span></p>`;
}

async function summary(f) {
  const box = $('.film-about', body);
  try {
    const a = await about(f);
    if (shownId !== f.id) return;
    if (a?.ot) { const ot = $('.film-ot', body); ot.textContent = a.ot; ot.hidden = false; }
    if (a?.w) { const w = $('[data-wiki]', body); w.href = 'https://en.wikipedia.org/wiki/' + a.w; w.hidden = false; }
    if (!a?.x) { box.remove(); return; }
    box.innerHTML = `<p class="summary is-clamped">${esc(a.x)}</p>`;
    const p = box.firstElementChild;
    if (p.scrollHeight > p.clientHeight + 4) box.insertAdjacentHTML('beforeend', '<button type="button" class="link summary-more" aria-expanded="false">More</button>');
  } catch {
    if (shownId !== f.id) return;
    box.innerHTML = '<p class="summary">The summary did not load. <button type="button" class="link" data-retry>Try again</button></p>';
  }
}

export function setTitle(f) {
  const h = $('.film-title', body);
  if (h?.clientWidth) h.innerHTML = fitted(f.t, h.clientWidth, { min: f.t.length > 40 ? 34 : 42, max: 72 });
}

function stepState(f) {
  const list = hooks.list();
  const i = list.findIndex(x => x.id === f.id);
  sheet.querySelector('[data-step="-1"]').disabled = i <= 0;
  sheet.querySelector('[data-step="1"]').disabled = i < 0 || i >= list.length - 1;
}

export function showFilm(f) {
  const wasOpen = sheet.open;
  if (wasOpen && shownId === f.id) { stepState(f); return; }
  shownId = f.id;
  if (!wasOpen) {
    if (wide.matches) sheet.show(); else sheet.showModal();
    document.documentElement.classList.add('has-sheet');
    document.documentElement.classList.toggle('has-modal', !wide.matches);
  }
  $('.sheet-keep', sheet).innerHTML = keepWide(f);
  body.innerHTML = html(f);
  body.scrollTop = 0;
  setTitle(f);
  stepState(f);
  summary(f);
  document.title = filmTitle(f);
  if (!wasOpen) sheet.focus({ preventScroll: true });
}

export function hideFilm() {
  document.title = HOME_TITLE;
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
    const next = list[i + d];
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
    else if ('allcast' in t.dataset) { t.closest('.names').classList.remove('is-cut'); t.parentElement.remove(); }
    else if ('retry' in t.dataset) summary(DB.byId.get(shownId));
    else if (t.classList.contains('summary-more')) {
      const open = $('.summary', body).classList.toggle('is-clamped') === false;
      t.textContent = open ? 'Less' : 'More';
      t.setAttribute('aria-expanded', String(open));
    }
  });
  sheet.addEventListener('cancel', e => { e.preventDefault(); hooks.close(); });
  document.addEventListener('keydown', e => {
    if (!sheet.open || e.defaultPrevented || e.target.matches('input, select, textarea')) return;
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
