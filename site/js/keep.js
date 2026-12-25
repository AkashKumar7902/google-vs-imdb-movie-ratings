// Films kept for tonight: saved in this browser, shareable in the address,
// shown as a ticket stub at the foot of the page.
import { DB } from './data.js';
import { S } from './state.js';
import { $, $$, esc, art, icon, share, toast, filmUrl } from './ui.js';

const KEY = 'double-bill:tonight';
let ids = [], tray, open;

export const isKept = id => ids.includes(id);

const keepLabel = f => `Keep ${f.t} for tonight`;

export function keepButton(f, tabindex = 0) {
  return `<button type="button" class="keep" data-keep="${f.id}" tabindex="${tabindex}" aria-pressed="${isKept(f.id)}" aria-label="${esc(keepLabel(f))}">${icon(isKept(f.id) ? 'check' : 'plus', 16)}</button>`;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    toast('This browser would not save the list');
  }
}

function stored() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    toast('The saved list could not be read');
    return [];
  }
}

function paintButtons() {
  $$('[data-keep]').forEach(b => {
    const on = isKept(b.dataset.keep);
    if (b.getAttribute('aria-pressed') === String(on)) return;
    b.setAttribute('aria-pressed', String(on));
    if (b.classList.contains('keep')) b.innerHTML = icon(on ? 'check' : 'plus', 16);
    else if (b.classList.contains('keep-wide')) b.innerHTML = wide(on);
  });
}

const wide = on => `${icon(on ? 'check' : 'plus', 18)}<span>${on ? 'Kept for tonight' : 'Keep for tonight'}</span>`;

// The worded button used inside a film.
export const keepWide = f => `<button type="button" class="keep-wide" data-keep="${f.id}" aria-pressed="${isKept(f.id)}">${wide(isKept(f.id))}</button>`;

function paintTray() {
  tray.hidden = !ids.length;
  document.documentElement.classList.toggle('has-tray', ids.length > 0);
  $('.stubs', tray).innerHTML = ids.map(id => {
    const f = DB.byId.get(id);
    return `<li><a class="stub" href="${filmUrl(id)}" data-open data-id="${id}" aria-label="${esc(f.t)}" title="${esc(f.t)}">${art(f, { eager: true })}</a><button type="button" class="stub-x" data-keep="${id}" aria-pressed="true" aria-label="Remove ${esc(f.t)}">${icon('x', 12)}</button></li>`;
  }).join('');
  $('.tray-pick', tray).textContent = `Pick from ${ids.length}`;
  paintPick();
}

// The kept films a pick could open: any but the one already open.
const others = () => ids.filter(id => id !== S.f);
export function paintPick() {
  $('.tray-pick', tray).setAttribute('aria-disabled', String(!others().length));
}

export function toggle(id) {
  const added = !isKept(id);
  ids = added ? [...ids, id] : ids.filter(x => x !== id);
  save();
  paintTray();
  paintButtons();
  if (added) $('.stubs', tray).scrollLeft = 1e6;
}

export function initKeep(openFilm) {
  open = openFilm;
  ids = stored().filter(id => DB.byId.has(id));

  // A shared list is added to whatever is already kept, then leaves the address.
  const params = new URLSearchParams(location.search);
  if (params.has('keep')) {
    const shared = params.get('keep').split(',').filter(id => DB.byId.has(id));
    ids = [...new Set([...ids, ...shared])];
    save();
    params.delete('keep');
    const q = params.toString().replace(/%2C/g, ',');
    history.replaceState(history.state, '', location.pathname + (q ? '?' + q : ''));
  }

  tray = document.createElement('aside');
  tray.className = 'tray';
  tray.setAttribute('aria-label', 'Kept for tonight');
  tray.innerHTML = `<p class="tray-name" aria-hidden="true">Tonight</p><ul class="stubs"></ul><div class="tray-end"><button type="button" class="tray-pick"></button><button type="button" class="tray-send">${icon('share', 16)}<span>Share list</span></button></div>`;
  document.body.append(tray);
  paintTray();

  $('.tray-pick', tray).addEventListener('click', () => {
    const from = others();
    if (from.length) open(from[Math.floor(Math.random() * from.length)]);
  });
  $('.tray-send', tray).addEventListener('click', () => share(`${location.origin}/?keep=${ids.join(',')}`, 'Films for tonight'));
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-keep]');
    if (!b) return;
    const id = b.dataset.keep, at = $$('.stub-x', tray).indexOf(b);
    toggle(id);
    if (at < 0) return;
    // The stub is gone: the next one, or wherever the film can be kept again.
    const left = $$('.stub-x', tray);
    (left[Math.min(at, left.length - 1)] || $('dialog[open] .keep-wide') || $(`.wall [data-keep="${id}"]`) || $('.wall .tile-link'))?.focus({ preventScroll: true });
  });
  addEventListener('storage', e => {
    if (e.key !== KEY) return;
    ids = stored().filter(id => DB.byId.has(id));
    paintTray();
    paintButtons();
  });
}
