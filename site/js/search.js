// Title and actor search as one combobox: two groups, keyboard first.
import { DB, index, squeeze, find, query, score, titleIx, peopleList, loadCredits } from './data.js';
import { esc, one, films } from './ui.js';

let uid = 0;

function hits(want) {
  // An exact title leads, then the typed run, then the typed words in any order; each
  // by popularity, the order the list is held in.
  const exact = [], run = [], loose = [];
  for (const f of DB.films) {
    const ix = titleIx(f);
    if (ix.k === want.q) { exact.push(f); continue; }
    const s = score(ix, want);
    if (s === 2 && run.length < 6) run.push(f);
    else if (s === 1 && loose.length < 6) loose.push(f);
  }
  const titles = [...exact, ...run, ...loose].slice(0, 6);
  const near = [], far = [];
  // Names arrive a moment after the films; the list is drawn again when they do.
  for (const p of DB.ready ? peopleList() : []) {
    const s = score(p.ix, want);
    if (s === 2) near.push(p);
    else if (s === 1 && far.length < 4) far.push(p);
    if (near.length === 4) break;
  }
  return { titles, people: [...near, ...far].slice(0, 4) };
}

// Embolden what the reader has not typed.
function marked(text, want) {
  const ix = index(text);
  const typed = (find(ix, want.q) >= 0 ? [want.q] : want.words)
    .map(w => { const s = find(ix, w); return [ix.at[s], ix.at[s + w.length - 1] + 1]; })
    .sort((a, b) => a[0] - b[0]);
  const rest = (a, b) => (b > a ? `<b>${esc(text.slice(a, b))}</b>` : '');
  let out = '', end = 0;
  for (const [a, b] of typed) {
    if (b <= end) continue;
    const from = Math.max(a, end);
    out += rest(end, from) + esc(text.slice(from, b));
    end = b;
  }
  return out + rest(end, text.length);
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
  let options = [], active = -1, awaited = false;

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
    const want = query(input.value);
    if (!want.q || !DB.films.length) return close();
    const { titles, people } = hits(want);
    if (!DB.ready && !awaited) {
      awaited = true;
      // A failure to load is reported by the page itself.
      loadCredits().then(() => { if (document.activeElement === input) render(); }, () => {});
    }
    let n = 0, html = '';
    if (titles.length) {
      html += '<div role="group" aria-label="Films" class="group"><div class="group-head" aria-hidden="true"><span>Films</span><i>IMDb</i><i class="head-l">Letterboxd</i><em>Google</em></div>' + titles.map(f =>
        `<div role="option" id="${id}-${n++}" class="opt" data-film="${f.id}"><span class="opt-art">${f.p ? `<img src="${esc(f.p)}" width="${f.pw}" height="${f.ph}" alt="">` : ''}</span><span class="opt-name">${marked(f.t, want)}</span><span class="opt-year">${f.y}</span><i class="opt-i">${f.ir == null ? '' : one(f.ir)}</i><i class="opt-i opt-l">${f.lr == null ? '' : one(f.lr)}</i><em class="opt-g">${f.gr == null ? '' : one(f.gr)}</em></div>`).join('') + '</div>';
    }
    if (people.length) {
      html += '<div role="group" aria-label="People" class="group"><div class="group-head" aria-hidden="true"><span>People</span></div>' + people.map(p =>
        `<div role="option" id="${id}-${n++}" class="opt opt-person" data-person="${esc(p.name)}"><span class="opt-name">${marked(p.name, want)}</span><span class="opt-n">${films(p.n)}</span></div>`).join('') + '</div>';
    }
    if (!n) html = DB.ready ? '<div class="opt-none">No film or actor by that name</div>' : '<div class="opt-none is-loading" aria-label="Loading"></div>';
    pop.innerHTML = html;
    pop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    options = [...pop.querySelectorAll('[role=option]')];
    setActive(-1);
  }

  function choose(o, pointer = false) {
    input.value = '';
    close();
    input.blur();
    if (o.dataset.film) onFilm(o.dataset.film, input);
    else onPerson(o.dataset.person, pointer);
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
  pop.addEventListener('click', e => { const o = e.target.closest('[role=option]'); if (o) choose(o, e.detail > 0); });
  return { reset() { input.value = ''; close(); } };
}
