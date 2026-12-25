// Small shared pieces: escaping, numbers, icons, poster art and fitted type.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const nf = n => n.toLocaleString('en-US');
export const one = v => v.toFixed(1);
// A percentile rank as "above n% of films".
export const above = pct => Math.min(99, Math.max(1, Math.round(pct)));
export const films = n => `${nf(n)} ${n === 1 ? 'film' : 'films'}`;
export const filmUrl = id => `/film/${id}`;

const paths = {
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.6-4.6"/>',
  x: '<path d="M5 5l14 14M19 5 5 19"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  check: '<path d="m4 12.5 5 5L20 6.5"/>',
  mix: '<path d="M2 7h20M2 17h20"/><path d="M15 5v4M8 15v4" stroke-width="5"/>',
  share: '<path d="M12 15V4M7.5 8 12 3.5 16.5 8M5 12v8h14v-8"/>',
};
export const icon = (name, size = 20) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true">${paths[name]}</svg>`;

export const DISPLAY = '"League Gothic"';
const meter = document.createElement('canvas').getContext('2d');
const widths = new Map();
// Width of a line of the display face at 100px, capitals and tracking included.
export function measure(text) {
  let w = widths.get(text);
  if (w === undefined) {
    meter.font = `100px ${DISPLAY}`;
    w = meter.measureText(text.toUpperCase()).width + text.length;
    widths.set(text, w);
  }
  return w;
}

// Break a title into n lines of similar width.
export function breakLines(text, n) {
  const words = text.split(/\s+/);
  if (n <= 1 || words.length === 1) return [words.join(' ')];
  n = Math.min(n, words.length);
  const seen = new Map();
  const solve = (i, k) => {
    const key = i + ':' + k;
    if (seen.has(key)) return seen.get(key);
    let out;
    if (k === 1) {
      const line = words.slice(i).join(' ');
      out = { cost: measure(line), lines: [line] };
    } else {
      for (let j = i + 1; j <= words.length - k + 1; j++) {
        const line = words.slice(i, j).join(' ');
        const rest = solve(j, k - 1);
        const cost = Math.max(measure(line), rest.cost);
        if (!out || cost < out.cost) out = { cost, lines: [line, ...rest.lines] };
      }
    }
    seen.set(key, out);
    return out;
  };
  return solve(0, n).lines;
}

// As few lines as will hold the title at a readable size, all set at one size.
export function fitted(text, width, { min, max }) {
  let lines, size;
  for (let n = 1; n <= 6; n++) {
    lines = breakLines(text, n);
    size = Math.min(max, (width / Math.max(...lines.map(measure))) * 98);
    if (size >= min) break;
  }
  return lines.map(l => `<span class="fit-line" style="font-size:${Math.floor(size)}px">${esc(l)}</span>`).join('');
}

const hash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };

// Sizes in card widths (cqi): each line fills the width, and the stack never outgrows the room it has.
function cqLines(lines, cap, room) {
  const sizes = lines.map(l => Math.min(cap, 8000 / measure(l)));
  const tall = sizes.reduce((t, s) => t + s + 3, -3);
  const scale = Math.min(1, room / tall);
  return lines.map((l, i) => `<span class="fit-line" style="font-size:${(sizes[i] * scale).toFixed(1)}cqi">${esc(l)}</span>`).join('');
}

const linesFor = t => (t.length <= 10 ? 1 : t.length <= 22 ? 2 : t.length <= 38 ? 3 : 4);

// A film with no poster gets a title card set from its own title.
function bill(f) {
  const cls = hash(f.id) % 2 ? 'bill-ink' : 'bill-buff';
  return `<span class="bill ${cls}"><span class="bill-title">${cqLines(breakLines(f.t, linesFor(f.t)), 34, 96)}</span><span class="bill-year">${f.y}</span></span>`;
}

// Poster art in a 2:3 frame, never wider than the original file. A sheet much
// wider than the frame is mounted whole on a lobby card, between year and title.
export function art(f, { eager = false } = {}) {
  if (!f.p) return bill(f);
  const ratio = f.ph / f.pw;
  const mounted = ratio < 1.35;
  const across = Math.min(86, 86 / ratio); // card widths the mounted sheet takes
  const img = `<img src="${esc(f.p)}" width="${f.pw}" height="${f.ph}" alt="" ${eager ? '' : 'loading="lazy" '}style="${mounted ? `width:${across.toFixed(1)}cqi` : `max-width:${f.pw}px`}" decoding="async">`;
  if (!mounted) return img;
  const room = Math.min(44, 150 - across * ratio - 30);
  return `<span class="lobby"><span class="lobby-year">${f.y}</span>${img}<span class="lobby-title">${cqLines(breakLines(f.t, linesFor(f.t)), 24, room)}</span></span>`;
}

let toastTimer;
export function toast(message) {
  let box = $('.toast');
  if (!box) {
    box = document.createElement('p');
    box.className = 'toast';
    box.setAttribute('role', 'status');
  }
  // Inside an open dialog, so that it is not hidden behind it.
  ($('dialog:modal') || document.body).append(box);
  box.textContent = message;
  box.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('is-on'), 2600);
}

// The system share sheet where there is one; otherwise the link is copied.
export async function share(url, title) {
  if (navigator.share) {
    try {
      await navigator.share({ url, title });
    } catch (err) {
      if (err.name !== 'AbortError') toast('Could not share the link');
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch {
    toast('Could not copy the link');
  }
}
