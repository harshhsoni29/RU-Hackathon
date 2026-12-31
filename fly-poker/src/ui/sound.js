/** Sound effects from the UI SFX "zen" pack. Silent until the first click or key press. */
import { createRecipe, createUISFX } from '../vendor/uisfx.js';
import { CUES, QUIET } from './sound-cues.js';

const PACK = 'zen';
let player = null;
let awake = false;

// Controls with their own sound, or none. Anything else gets a soft tap.
const CLICKS = [
  ['[data-sound], [data-guide], [data-guide-open], [data-fg], [data-fly-pick], [data-deal], [data-next], [data-new-table], [data-auto], [data-fly], .bet-btn, .bet-less, .bet-clear, .bet-skip, .bet-rebuy, .fb-close', null],
  ['[data-act="quick"], [data-act="host"], [data-act="join"], [data-act="again"], [data-act="start"], [data-act="leave"], [data-act="bet"], [data-act="less"], [data-act="clear"], [data-act="lockin"], [data-act="copy"], [data-act="board"], [data-act="close"], [data-act="guide"], [data-act="brain"], [data-act="finish"], [data-act="bot"]', null],
  ['[data-enter]', 'enter'], ['[data-shuffle]', 'shuffle'], ['[data-speed-cycle]', 'speed'], ['#bet-view', 'view'],
  ['[data-reset]', 'reset'], ['[data-leave]', 'leave'], ['[data-help-open]', 'open'],
  ['[data-help-close], [data-undo], [data-scrim], [data-howto-ok], .bet-banner-close', 'close'],
  ['[data-act="mode"], [data-act="chip"], [data-act="scale"], [data-act="tab"], .bet-chip, [role="tab"]', 'select'],
];

export function sfx(name) {
  const cue = CUES[name];
  if (!cue || !awake || document.hidden) return;
  try {
    player.play(cue, QUIET.has(name) ? { volume: createRecipe(PACK, cue).defaultVolume * 0.6, cooldownMs: 90 } : undefined);
  } catch { /* sound is optional */ }
}

const ICON = (on) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l6-5v16l-6-5H3z" fill="currentColor"/><path d="${on ? 'M16 8.5a5 5 0 0 1 0 7M18.8 5.5a9 9 0 0 1 0 13' : 'M16.5 9.5l5 5m0-5l-5 5'}" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>`;

function paintToggles() {
  const on = player.isEnabled();
  for (const b of document.querySelectorAll('[data-sound]')) {
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', 'Sound effects');
    b.dataset.tip = on ? 'Mute sound' : 'Turn sound on';
    b.innerHTML = ICON(on);
  }
}

export function mountSound() {
  try {
    player = createUISFX({ pack: PACK, volume: 0.8, preferences: { key: 'fly-sound' } });
  } catch { return; }
  const wake = (e) => {
    if (!e.isTrusted || awake) return;
    awake = true;
    player.unlock().catch(() => {});
    player.preload(Object.values(CUES)).catch(() => {});
  };
  for (const type of ['pointerdown', 'keydown', 'click']) addEventListener(type, wake, true);

  addEventListener('click', (e) => {
    const b = e.target.closest?.('button');
    if (!b || b.disabled) return;
    if (b.matches('[data-sound]')) {
      player.setEnabled(!player.isEnabled());
      paintToggles();
      sfx('soundOn');
      return;
    }
    if (b.matches('[data-more], [data-log-tab]')) {
      const open = b.matches('[data-more]') ? b.getAttribute('aria-expanded') === 'true' : b.closest('.log-drawer').classList.contains('open');
      sfx(open ? 'collapse' : 'expand');
      return;
    }
    const hit = CLICKS.find(([sel]) => b.matches(sel));
    sfx(hit ? hit[1] : 'tap');
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) player.stopAll(); });
  paintToggles();
}

/** Sound for a panel that opens and closes through its `is-open` class. */
export function watchPanel(node) {
  if (!node) return;
  let open = node.classList.contains('is-open');
  new MutationObserver(() => {
    const now = node.classList.contains('is-open');
    if (now !== open) sfx(now ? 'open' : 'close');
    open = now;
  }).observe(node, { attributes: true, attributeFilter: ['class'] });
}
