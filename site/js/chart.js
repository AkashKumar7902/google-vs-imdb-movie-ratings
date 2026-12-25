// The diverging histogram: every film with both scores is one mark, placed by which
// audience liked it more. Many films are bricks; a small group becomes its posters;
// a handful is set out as bills.
import { $, esc, art, one, nf, filmUrl } from './ui.js';

export const NEAR = 5; // percentile points within which the two audiences agree
export const sideOf = f => (f.gap > NEAR ? 'g' : f.gap < -NEAR ? 'i' : 'a');

const BILLS = 8, POSTERS = 440;
const TOP = 34; // room for the "Typical film" marker
const SIDES = { i: 'IMDb liked more', a: 'Agreed', g: 'Google liked more' };
const still = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(hover: none)');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = x => 1 - (1 - x) ** 4;

// Both scores, each under its own name.
export const pair = f => `<span class="pair"><span class="n-i"><small>IMDb</small><b>${one(f.ir)}</b><i>/10</i></span><span class="n-g"><small>Google</small><b>${one(f.gr)}</b><i>/5</i></span></span>`;
export const spoken = f => `${f.t}, ${f.y}, IMDb ${one(f.ir)} out of 10, Google ${one(f.gr)} out of 5`;

const link = (f, cls, inner, extra = '') => `<a class="${cls}" href="${filmUrl(f.id)}" data-open data-id="${f.id}" aria-label="${esc(spoken(f))}"${extra}>${inner}</a>`;

export function createChart(root, { onOpen }) {
  root.innerHTML = `<div class="stage" tabindex="0" role="application" aria-roledescription="chart" aria-label="Films by which audience liked them more. Arrow keys move, Enter opens.">
<i class="band" hidden></i><canvas aria-hidden="true"></canvas><div class="marks"></div><i class="zero" hidden></i><p class="typical" hidden><span>Typical film</span></p>
<i class="sel" hidden></i><i class="opened" hidden></i><div class="tip" hidden></div></div>
<p class="stage-foot"><span class="agreed-at">Agreed</span><span class="by-rank">Scores compared by rank</span></p>
<ul class="slice" aria-label="Films in this column" hidden></ul>
<p class="sr say" aria-live="polite"></p>`;
  const stage = $('.stage', root), canvas = $('canvas', root), marks = $('.marks', root), band = $('.band', root);
  const zero = $('.zero', root), typical = $('.typical', root), ring = $('.sel', root), opened = $('.opened', root), tip = $('.tip', root);
  const foot = $('.stage-foot', root), agreedAt = $('.agreed-at', root), slice = $('.slice', root), say = $('.say', root);
  const ctx = canvas.getContext('2d');

  let films = [];       // ordered from most IMDb to most Google
  let items = [];       // one per film: { f, x, y, w, h, col }
  let cols = new Map(); // column (or row) key to its items
  let at = new Map();   // film id to item
  let mode = 'bricks', turned = false, W = 0, H = 0, colW = 0, colN = 0;
  let selected = null, openId = '', raf = 0, colors = null, hanging = false, last = '', sections = [];

  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const palette = () => colors || (colors = { i: css('--color-ink'), g: css('--color-accent'), a: css('--color-agreed') });

  // The height a screenful leaves for the chart.
  const room = () => (W < 600 ? clamp(Math.round(innerHeight * 0.46), 320, 420) : clamp(innerHeight - 392, 340, 540));

  function group(key) {
    cols = new Map();
    for (const f of films) {
      const k = key(f);
      if (!cols.has(k)) cols.set(k, []);
      cols.get(k).push({ f, col: k });
    }
    return Math.max(1, ...[...cols.values()].map(v => v.length));
  }

  // Columns a few points wide; agreed films never share a column with the rest.
  const binner = (step, limit) => {
    const half = (Math.round((2 * NEAR) / step) - 1) / 2;
    return f => {
      if (sideOf(f) === 'a') return clamp(Math.round(f.gap / step), -half, half);
      return Math.sign(f.gap) * clamp(Math.round(Math.abs(f.gap) / step), half + 1, limit);
    };
  };

  function layBricks() {
    const small = W < 600;
    const step = small ? 10 : (2 * NEAR) / 3;
    const reach = Math.max(30, ...films.map(f => Math.abs(f.gap)));
    const limit = Math.ceil(Math.min(reach, small ? 74 : 90) / step);
    const tallest = group(binner(step, limit));
    H = room();
    colN = limit;
    colW = W / (2 * limit + 1);
    const pad = small ? 2 : 4;
    let s = 14, gap = 1, per = 1;
    for (; s > 1.5; s -= 0.25) {
      gap = s >= 3.5 ? 1 : 0.6;
      per = Math.floor((colW - pad + gap) / (s + gap));
      if (per >= 1 && Math.ceil(tallest / per) * (s + gap) <= H - TOP) break;
    }
    per = Math.max(1, per);
    H = Math.max(240, Math.ceil(Math.ceil(tallest / per) * (s + gap)) + TOP);
    for (const [k, list] of cols) {
      list.sort((a, b) => a.f.n - b.f.n); // the well known at the foot
      const x0 = (k + limit) * colW + (colW - (per * (s + gap) - gap)) / 2;
      list.forEach((p, i) => Object.assign(p, { x: x0 + (i % per) * (s + gap), y: H - s - Math.floor(i / per) * (s + gap), w: s, h: s }));
    }
  }

  // Posters in columns, the axis cut to the films there are.
  function layPosters() {
    // In a big group the last few at each end share the end columns, so the rest can be larger.
    const trim = films.length > 150 ? Math.floor(films.length * 0.01) : 0;
    let lo = films[trim].gap, hi = films[films.length - 1 - trim].gap;
    const far = Math.max(Math.abs(lo), Math.abs(hi), 20);
    lo = Math.min(lo, -0.42 * far);
    hi = Math.max(hi, 0.42 * far);
    const base = room();
    const lay = w => {
      const n = Math.max(2, Math.floor((W + 3) / (w + 3)));
      const tallest = group(f => Math.round(clamp((f.gap - lo) / (hi - lo), 0, 1) * (n - 1)));
      return { w, n, tall: tallest * (w * 1.5 + 3) + TOP };
    };
    // Stacks that fit the screen stand on the axis. Taller ones hang from it,
    // so that the axis and the thick of the group are what is first seen.
    let fit = null;
    for (let w = 72; w >= 24 && !fit; w--) { const t = lay(w); if (t.tall <= base) fit = t; }
    hanging = !fit;
    for (let w = 34; w >= 24 && !fit; w--) { const t = lay(w); if (t.tall <= 720) fit = t; }
    const { w, n } = lay(fit ? fit.w : 24);
    const h = w * 1.5;
    const tallest = Math.max(...[...cols.values()].map(v => v.length));
    H = Math.ceil(Math.max(240, tallest * (h + 3) + TOP));
    for (const [k, list] of cols) {
      list.sort((a, b) => a.f.n - b.f.n);
      list.forEach((p, i) => Object.assign(p, { x: (k / (n - 1)) * (W - w), y: hanging ? TOP + i * (h + 3) : H - h - i * (h + 3), w, h }));
    }
    return g => ((g - lo) / (hi - lo)) * (W - w) + w / 2;
  }

  // The same, turned on its side for a phone: IMDb's favourites at the top, in three
  // named sections. Each visual row is one column of the keyboard's grid.
  function layRows() {
    const rail = 16, head = 30;
    const want = films.length <= 90 ? 46 : films.length <= 200 ? 38 : 31;
    const per = Math.floor((W - rail + 4) / (want + 4));
    const w = (W - rail - (per - 1) * 4) / per, h = w * 1.5;
    cols = new Map();
    sections = [];
    let y = 0, row = 0;
    for (const side of ['i', 'a', 'g']) {
      const list = films.filter(f => sideOf(f) === side);
      if (!list.length) continue;
      const top = y;
      y += head;
      for (let i = 0; i < list.length; i += per, row++) {
        cols.set(row, list.slice(i, i + per).map((f, j) => ({ f, col: row, x: rail + j * (w + 4), y, w, h })));
        y += h + 4;
      }
      sections.push({ side, top, foot: y - 4 });
      y += 22;
    }
    H = Math.ceil(y - 26);
  }

  const median = () => films[films.length >> 1];

  function place(el, box, pad = 0) {
    el.style.left = box.x - pad + 'px';
    el.style.top = box.y - pad + 'px';
    el.style.width = box.w + pad * 2 + 'px';
    el.style.height = box.h + pad * 2 + 'px';
  }

  function drawBricks(from, t) {
    const c = palette();
    ctx.clearRect(0, 0, W, H);
    items.forEach((p, n) => {
      let { x, y, w, h } = p, alpha = 1;
      if (from) {
        const e = ease(clamp((t - (n % 41) * 3) / 560, 0, 1));
        const was = from.get(p.f.id) || { x: p.x, y: from.size ? p.y - 60 : H, w: p.w, h: p.h, fresh: true };
        x = was.x + (x - was.x) * e;
        y = was.y + (y - was.y) * e;
        w = was.w + (w - was.w) * e;
        h = was.h + (h - was.h) * e;
        if (was.fresh) alpha = e;
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = c[sideOf(p.f)];
      ctx.fillRect(x, y, w, h);
    });
    ctx.globalAlpha = 1;
  }

  function animateBricks(from) {
    cancelAnimationFrame(raf);
    if (!from) return drawBricks();
    const start = performance.now();
    const tick = () => {
      const t = performance.now() - start;
      if (t >= 700) return drawBricks();
      drawBricks(from, t);
      raf = requestAnimationFrame(tick);
    };
    drawBricks(from, 0);
    raf = requestAnimationFrame(tick);
  }

  function animateMarks(from) {
    if (!from) return;
    [...marks.children].forEach((el, n) => {
      const p = items[n];
      const was = from.get(p.f.id);
      const start = was
        ? { transform: `translate(${was.x - p.x}px, ${was.y - p.y}px) scale(${was.w / p.w}, ${was.h / p.h})`, opacity: 1 }
        : { transform: 'translateY(-24px)', opacity: 0 };
      el.animate([start, { transform: 'none', opacity: 1 }], { duration: 520, delay: (n % 41) * 4, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' });
    });
  }

  function draw(animate) {
    const held = marks.contains(document.activeElement) ? document.activeElement.dataset.id : '';
    const from = animate && !still.matches ? new Map(items.map(p => [p.f.id, p])) : null;
    clear();
    W = stage.clientWidth;
    if (!W || !films.length) { items = []; return; }
    const small = W < 600;
    mode = films.length <= BILLS ? 'bills' : films.length <= POSTERS ? 'posters' : 'bricks';
    turned = mode === 'posters' && small;
    let xOf = null;
    hanging = false;
    if (mode === 'bricks') { layBricks(); xOf = g => (g / (small ? 10 : (2 * NEAR) / 3) + colN + 0.5) * colW; }
    else if (turned) layRows();
    else if (mode === 'posters') xOf = layPosters();
    else group(f => films.indexOf(f));
    items = [...cols.keys()].sort((a, b) => a - b).flatMap(k => cols.get(k));
    at = new Map(items.map(p => [p.f.id, p]));
    stage.dataset.mode = mode;
    stage.classList.toggle('is-turned', turned);
    stage.classList.toggle('is-hanging', hanging);
    root.classList.toggle('is-hanging', hanging);
    stage.style.height = mode === 'bills' ? 'auto' : H + 'px';

    canvas.hidden = mode !== 'bricks';
    if (mode === 'bricks') {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      marks.innerHTML = '';
      animateBricks(from);
    } else if (mode === 'posters') {
      marks.innerHTML = items.map(p => link(p.f, `mk mk-${sideOf(p.f)}`, art(p.f, { eager: true }), ` tabindex="-1" style="left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px"`)).join('');
      animateMarks(from);
    } else {
      marks.innerHTML = items.map(p => link(p.f, `hand hand-${sideOf(p.f)}`, `<span class="hand-art">${art(p.f, { eager: true })}</span><span class="hand-title">${esc(p.f.t)} <small>${p.f.y}</small></span>${pair(p.f)}`, ' tabindex="-1"')).join('');
      const base = stage.getBoundingClientRect();
      [...marks.children].forEach((el, n) => {
        const r = $('.hand-art', el).getBoundingClientRect();
        Object.assign(items[n], { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
      });
      if (from) [...marks.children].forEach((el, n) => el.animate([{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: n * 60, easing: 'ease-out', fill: 'backwards' }));
    }

    // The line of agreement, and where the middle film of this group sits.
    zero.hidden = !xOf;
    typical.hidden = !xOf;
    agreedAt.hidden = !xOf;
    foot.hidden = mode === 'bills'; // nothing is placed by rank when the films are set out as bills
    if (xOf) {
      const x = xOf(0), m = xOf(median().gap);
      zero.style.left = agreedAt.style.left = x + 'px';
      typical.style.left = m + 'px';
      typical.classList.toggle('is-left', m > W - 110);
    }
    band.hidden = true;
    if (turned) {
      // Each section under its own name, with a spine in its colour down the side.
      marks.insertAdjacentHTML('beforeend', sections.map(s => `<h3 class="turn-head turn-${s.side}" style="top:${s.top}px">${SIDES[s.side]}</h3><i class="spine spine-${s.side}" style="top:${s.top}px;height:${s.foot - s.top}px"></i>`).join(''));
    }
    placeOpened();
    if (held) $(`[data-id="${held}"]`, marks)?.focus({ preventScroll: true });
  }

  function placeOpened() {
    const p = openId && at.get(openId);
    opened.hidden = !p || !films.length;
    if (p) place(opened, p, 2);
  }

  function clear() {
    selected = null;
    ring.hidden = true;
    tip.hidden = true;
    slice.hidden = true;
    band.hidden = true;
  }

  function showTip(p) {
    tip.innerHTML = `<span class="tip-art">${art(p.f, { eager: true })}</span><span class="tip-text"><span class="tip-title">${esc(p.f.t)}</span><small>${p.f.y}</small>${pair(p.f)}</span>`;
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    const right = p.x + p.w + 14;
    tip.style.left = clamp(right + tw > W ? p.x - tw - 14 : right, 0, Math.max(0, W - tw)) + 'px';
    tip.style.top = clamp(p.y + p.h / 2 - th / 2, 0, Math.max(0, stage.clientHeight - th)) + 'px';
  }

  // Under a finger a brick is too small to read, so its whole column is laid out below.
  function showSlice(p) {
    const list = cols.get(p.col);
    const near = [p, ...list.filter(q => q !== p).sort((a, b) => a.f.n - b.f.n)].slice(0, 24);
    slice.innerHTML = near.map((q, i) => `<li>${link(q.f, i ? 'sl' : 'sl is-picked', `<span class="sl-art">${art(q.f, { eager: i < 5 })}</span><span class="sl-title">${esc(q.f.t)}</span>${pair(q.f)}`)}</li>`).join('')
      + (list.length > near.length ? `<li class="sl-rest">+${nf(list.length - near.length)}</li>` : '');
    slice.hidden = false;
    slice.scrollLeft = 0;
  }

  function select(p, how) {
    if (!p) return clear();
    selected = p;
    last = p.f.id;
    ring.hidden = false;
    place(ring, p, mode === 'bricks' ? 3 : 2);
    band.hidden = mode !== 'bricks';
    if (mode === 'bricks') place(band, { x: (p.col + colN) * colW, y: TOP, w: colW, h: H - TOP });
    const finger = how === 'touch' || how === 'drag' || (how === 'key' && coarse.matches);
    if (mode === 'bills') tip.hidden = true;
    else if (finger || (how === 'key' && W < 600)) { tip.hidden = true; if (mode === 'bricks') showSlice(p); else showTip(p); }
    else { slice.hidden = true; showTip(p); }
    if (how === 'touch' && !slice.hidden) {
      const over = slice.getBoundingClientRect().bottom - innerHeight;
      if (over > 0) scrollBy({ top: over, behavior: still.matches ? 'instant' : 'smooth' });
    }
    if (how === 'key') say.textContent = spoken(p.f);
  }

  function hit(x, y) {
    if (mode === 'bricks' && W < 600) {
      // Any touch in a column finds it, however short the stack.
      const want = Math.floor(x / colW) - colN;
      const key = [...cols.keys()].sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
      if (key === undefined || Math.abs(key - want) > 1) return null;
      return cols.get(key).reduce((a, b) => ((b.x - x) ** 2 + (b.y - y) ** 2 < (a.x - x) ** 2 + (a.y - y) ** 2 ? b : a));
    }
    let best = null, d = mode === 'bricks' ? 16 * 16 : 4;
    for (const p of items) {
      const dx = Math.max(p.x - x, 0, x - p.x - p.w), dy = Math.max(p.y - y, 0, y - p.y - p.h);
      const q = dx * dx + dy * dy;
      if (q <= d) { d = q; best = p; if (!q) break; }
    }
    return best;
  }

  const local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let pointer = 'mouse', downX = 0;
  stage.addEventListener('pointerdown', e => { pointer = e.pointerType || 'mouse'; downX = e.clientX; });
  stage.addEventListener('pointermove', e => {
    if (mode === 'bills') return;
    if (e.pointerType === 'mouse') {
      const p = hit(...local(e));
      stage.style.cursor = p ? 'pointer' : '';
      if (p !== selected) select(p, 'mouse');
    } else if (mode === 'bricks' && Math.abs(e.clientX - downX) > 10) { // drag along the chart
      const p = hit(...local(e));
      if (p && p !== selected) select(p, 'drag');
    }
  });
  stage.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') clear(); });
  stage.addEventListener('click', e => {
    if (e.target.closest('a')) return; // a poster opens its own film
    const p = hit(...local(e));
    if (pointer === 'mouse') { if (p) onOpen(p.f.id); }
    else select(p, 'touch');
  });

  stage.addEventListener('focus', () => {
    if (selected || !films.length || !stage.matches(':focus-visible')) return;
    select(at.get(last) || at.get(median().id), 'key');
  });
  stage.addEventListener('blur', () => { if (!coarse.matches) clear(); });
  stage.addEventListener('keydown', e => {
    if (e.key === 'Escape' && selected) { e.preventDefault(); clear(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && selected) { e.preventDefault(); onOpen(selected.f.id); return; }
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], Home: [-1e6, 0], End: [1e6, 0] };
    if (!moves[e.key] || !items.length) return;
    e.preventDefault();
    if (!selected) return select(at.get(median().id), 'key');
    let [across, along] = moves[e.key];
    if (hanging) along = -along;
    let next;
    if (mode === 'bills') next = items[clamp(items.indexOf(selected) + (across || -along), 0, items.length - 1)];
    else {
      // On its side, up and down step between rows, left and right along one.
      if (turned && !/Home|End/.test(e.key)) [across, along] = [-along, across];
      const keys = [...cols.keys()].sort((a, b) => a - b);
      const i = keys.indexOf(selected.col), j = cols.get(selected.col).indexOf(selected);
      if (across) {
        const list = cols.get(keys[clamp(i + across, 0, keys.length - 1)]);
        next = list[Math.min(j, list.length - 1)];
      } else next = cols.get(selected.col)[clamp(j + along, 0, cols.get(selected.col).length - 1)];
    }
    select(next, 'key');
    const r = stage.getBoundingClientRect(), y = r.top + next.y;
    if (y < 130) scrollBy({ top: y - 160, behavior: 'instant' });
    else if (y + next.h > innerHeight) scrollBy({ top: y + next.h - innerHeight + 24, behavior: 'instant' });
  });

  new ResizeObserver(() => { if (stage.clientWidth && stage.clientWidth !== W) draw(false); }).observe(stage);

  return {
    show(list) {
      films = [...list].sort((a, b) => a.gap - b.gap || a.n - b.n);
      draw(items.length > 0 || films.length > BILLS);
    },
    mark(id) { openId = id || ''; if (id) last = id; placeOpened(); },
    order: () => films,
    mode: () => mode,
  };
}
