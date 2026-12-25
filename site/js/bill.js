// The double bill at the top: one film Google viewers liked far more than IMDb
// voters did, and one the other way round. Each bar is filled to where the score
// ranks among films that have both, so the two scales can be compared by eye.
import { DB } from './data.js';
import { esc, art, one, above, filmUrl } from './ui.js';

const PAIRS = [
  ['tt0267913', 'tt15398776'], // Scooby-Doo / Oppenheimer
  ['tt1099212', 'tt2527336'],  // Twilight / Star Wars: The Last Jedi
  ['tt0457510', 'tt1454468'],  // Nacho Libre / Gravity
  ['tt0381707', 'tt0416449'],  // White Chicks / 300
];

function half(f) {
  const bar = (cls, name, value, scale, pct) =>
    `<span class="db-col ${cls}" style="--h:${pct / 100}"><b>${one(value)}<small>/${scale}</small></b><i></i><span>${name}</span><em>above<br>${above(pct)}%</em></span>`;
  const who = f.gp > f.ip ? 'Google viewers' : 'IMDb voters';
  return `<a class="db-film" href="${filmUrl(f.id)}" data-open data-id="${f.id}" aria-label="${esc(`${f.t}, ${f.y}: ${who} rank it far higher. IMDb ${one(f.ir)} out of 10, above ${above(f.ip)}% of films; Google ${one(f.gr)} out of 5, above ${above(f.gp)}%`)}">
<span class="db-art">${art(f, { eager: true })}</span><span class="db-cols" aria-hidden="true">${bar('is-i', 'IMDb', f.ir, 10, f.ip)}${bar('is-g', 'Google', f.gr, 5, f.gp)}</span><span class="db-name" aria-hidden="true">${esc(f.t)}</span></a>`;
}

export function double() {
  const pair = PAIRS[Math.floor(Math.random() * PAIRS.length)];
  return `<div class="dbill" role="group" aria-label="Where the two audiences part">${pair.map(id => half(DB.byId.get(id))).join('')}</div>`;
}
