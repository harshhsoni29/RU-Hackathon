/** Title card. Play stays blocked until the rail control is used. */

import { playWipe, reducedMotion, staggerIn } from './ux.js';
import { FULL_HOUSE } from './fullhouse.js';

function colorHex(color) {
  return `#${(color >>> 0).toString(16).padStart(6, '0')}`;
}

const BLURB = 'Six flies. One table. Bet on the winner.';

export function mountTitle(onEnter, lineup = [], onGuide, onShuffle) {
  const rosterHtml = (flies) => flies.map((fly) => `
    <li>
      <button type="button" data-guide="${fly.id}" aria-haspopup="dialog" aria-label="${fly.name}: open fly guide">
        <i style="background:${colorHex(fly.color)}"></i>
        <strong>${fly.name}</strong>
      </button>
    </li>`).join('');
  const guideAll = '<li><button type="button" class="lineup-all" data-guide="" aria-haspopup="dialog">Fly guide</button></li>';

  const root = document.createElement('section');
  root.id = 'title';
  root.innerHTML = `
    <div class="title-slash title-slash--b" aria-hidden="true"></div>
    <div class="title-copy">
      <h1 aria-label="Full Houseflies">
        <span class="title-line" aria-hidden="true">Full</span>
        <span class="title-line" aria-hidden="true">House<span class="title-accent">flies</span></span>
      </h1>
      <p class="title-blurb">${BLURB}</p>
      <ul class="lineup">${rosterHtml(lineup)}${guideAll}</ul>
      <div class="title-actions">
        <button type="button" class="ui-btn ui-btn--primary sh-wedge" data-enter>Play solo</button>
        <button type="button" class="ui-btn sh-wedge sh-wedge--ghost" data-shuffle>Shuffle flies</button>
      </div>
      <div class="title-party" data-party-slot></div>
    </div>
    <button type="button" class="sound-btn" data-sound aria-label="Sound effects"></button>
    ${FULL_HOUSE}
  `;
  document.body.appendChild(root);
  staggerIn(root.querySelectorAll('.lineup li, .title-actions, .title-party'), 50);
  const button = root.querySelector('[data-enter]');
  button.addEventListener('click', () => {
    root.classList.add('is-leaving');
    const finish = () => {
      root.hidden = true;
      onEnter();
    };
    if (reducedMotion()) finish();
    else {
      playWipe();
      setTimeout(finish, 220);
    }
  });
  root.querySelector('.lineup').addEventListener('click', (event) => {
    const pick = event.target.closest('[data-guide]');
    if (pick) onGuide?.(pick.dataset.guide || null, pick);
  });
  root.querySelector('[data-shuffle]')?.addEventListener('click', async () => {
    await onShuffle?.();
    location.reload();
  });
  return {
    root,
    /** Back to the title from a solo table. `resume` says that table can be picked up again, `riding` is the bet still on it. */
    reopen({ lineup: flies, resume, riding = '' }) {
      root.querySelector('.title-blurb').textContent = riding ? `Your ${riding} bet is still in play. Shuffling gives it up.` : BLURB;
      root.querySelector('.lineup').innerHTML = rosterHtml(flies) + guideAll;
      button.textContent = resume ? 'Keep playing' : 'Play solo';
      root.classList.remove('is-leaving');
      root.hidden = false;
      button.focus({ preventScroll: true });
    },
    isOpen() {
      return !root.hidden;
    },
  };
}
