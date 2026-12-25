// The trailer theatre. Nothing is asked of YouTube until the poster is pressed.
import { esc, icon } from './ui.js';

let theatre, screen, opener;

function build() {
  theatre = document.createElement('dialog');
  theatre.id = 'theatre';
  theatre.innerHTML = `<button type="button" class="ib theatre-x" autofocus aria-label="Close trailer">${icon('x', 24)}</button><div class="theatre-screen"></div>`;
  screen = theatre.querySelector('.theatre-screen');
  theatre.addEventListener('click', e => {
    // the button, or the black surround
    if (e.target === theatre || e.target.closest('.theatre-x')) theatre.close();
  });
  // Emptying the screen is what stops playback.
  theatre.addEventListener('close', () => {
    screen.replaceChildren();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  });
  document.body.append(theatre);
}

function play(video, title, button) {
  if (!theatre) build();
  opener = button;
  theatre.setAttribute('aria-label', `${title}, trailer`);
  screen.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(video)}?autoplay=1&playsinline=1&rel=0" title="${esc(title)}, trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  theatre.showModal();
}

export function closeTrailer() {
  if (theatre?.open) {
    opener = null;
    theatre.close();
  }
}

// Turn a film's poster into its play button.
export function offerTrailer(poster, video, title) {
  if (poster.querySelector('.trailer-play')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'trailer-play';
  button.setAttribute('aria-label', `Play the trailer for ${title}`);
  button.innerHTML = '<span aria-hidden="true"><b></b>Trailer</span>';
  button.addEventListener('click', () => play(video, title, button));
  poster.append(button);
}
