// Title and actor search as one combobox: two groups, keyboard first.
import { DB, index, squeeze, find } from './data.js';
import { esc, one, films } from './ui.js';

let uid = 0;

function hits(q) {
  // An exact title leads; the rest follow by popularity, the order the list is held in.
  const exact = [], more = [];
  for (const f of DB.films) {
    if (f._t.k === q) exact.push(f);
    else if (more.length < 6 && find(f._t, q) >= 0) more.push(f);
  }
  const titles = [...exact, ...more].slice(0, 6);
  const people = [];
  for (const p of DB.people) {
    if (find(p.ix, q) >= 0) people.push(p);
    if (people.length === 4) break;
  }
  return { titles, people };
}

// Embolden what the reader has not typed.
function marked(text, q) {
  const ix = index(text);
  const s = find(ix, q);
  if (s < 0) return esc(text);
  const a = ix.at[s], b = ix.at[s + q.length - 1] + 1;
  const head = text.slice(0, a), tail = text.slice(b);
  return `${head ? `<b>${esc(head)}</b>` : ''}${esc(text.slice(a, b))}${tail ? `<b>${esc(tail)}</b>` : ''}`;
}

export function combobox(box, { onFilm, onPerson, onText, inline = false }) {
  const input = box.querySelector('input');
  const pop = box.querySelector('.listbox');
  const id = 'lb' + (++uid);
  pop.id = id;
  pop.setAttribute('role', 'listbox');
  pop.setAttribute('aria-label', 'Matches');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', id);
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  let options = [], active = -1;

  const close = () => {
    pop.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const setActive = i => {
    active = i;
    options.forEach((o, n) => o.setAttribute('aria-selected', String(n === i)));
    if (i >= 0) {
      input.setAttribute('aria-activedescendant', options[i].id);
      options[i].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };

  function render() {
    const q = squeeze(input.value);
    if (!q || !DB.films.length) return close();
    const { titles, people } = hits(q);
    let n = 0, html = '';
    if (titles.length) {
      html += '<div role="group" aria-label="Films" class="group"><div class="group-head" aria-hidden="true"><span>Films</span><i>IMDb</i><em>Google</em></div>' + titles.map(f =>
        `<div role="option" id="${id}-${n++}" class="opt" data-film="${f.id}"><span class="opt-art">${f.p ? `<img src="${esc(f.p)}" width="${f.pw}" height="${f.ph}" alt="">` : ''}</span><span class="opt-name">${marked(f.t, q)}</span><span class="opt-year">${f.y}</span><i class="opt-i">${f.ir == null ? '' : one(f.ir)}</i><em class="opt-g">${f.gr == null ? '' : one(f.gr)}</em></div>`).join('') + '</div>';
    }
    if (people.length) {
      html += '<div role="group" aria-label="People" class="group"><div class="group-head" aria-hidden="true"><span>People</span></div>' + people.map(p =>
        `<div role="option" id="${id}-${n++}" class="opt opt-person" data-person="${esc(p.name)}"><span class="opt-name">${marked(p.name, q)}</span><span class="opt-n">${films(p.n)}</span></div>`).join('') + '</div>';
    }
    if (!n) html = '<div class="opt-none">No film or actor by that name</div>';
    pop.innerHTML = html;
    pop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    options = [...pop.querySelectorAll('[role=option]')];
    setActive(-1);
  }

  function choose(o) {
    input.value = '';
    close();
    input.blur();
    if (o.dataset.film) onFilm(o.dataset.film);
    else onPerson(o.dataset.person);
  }

  input.addEventListener('input', render);
  input.addEventListener('focus', () => { if (input.value) render(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (pop.hidden) return render();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      if (options.length) setActive(active < 0 && d < 0 ? options.length - 1 : (active + d + options.length) % options.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0) choose(options[active]);
      else if (squeeze(input.value)) {
        const q = input.value.trim();
        input.value = '';
        close();
        input.blur();
        onText(q);
      }
    } else if (e.key === 'Escape') {
      if (!pop.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
      else if (input.value) { e.preventDefault(); e.stopPropagation(); input.value = ''; }
    }
  });
  if (!inline) input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }, 120));
  pop.addEventListener('mousedown', e => e.preventDefault());
  pop.addEventListener('pointermove', e => {
    const o = e.target.closest('[role=option]');
    if (o && e.pointerType === 'mouse') setActive(options.indexOf(o));
  });
  pop.addEventListener('click', e => { const o = e.target.closest('[role=option]'); if (o) choose(o); });
  return { reset() { input.value = ''; close(); } };
}
