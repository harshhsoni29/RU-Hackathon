/** The fly guide: one infographic per fly, opened from the title screen or during play. */
import { GUIDE, MAP_SPOTS, guideFor, oddsTier } from './flyguide-data.js';
import { fillPortraits, portraitShots, warmPortraits } from './flyportrait.js';
import { sfx } from './sound.js';
import { badge } from './brain/parts.js';

const marks = new Map();
/** The same accessory icon the brain panel uses, with its frame fitted to the drawing. */
function mark(fly) {
  if (!marks.has(fly.accessory)) {
    const svg = badge(fly.accessory);
    svg.setAttribute('class', 'fg-icon');
    svg.style.cssText = 'position:fixed;visibility:hidden';
    document.body.append(svg);
    const b = svg.getBBox();
    svg.remove();
    svg.removeAttribute('style');
    const side = Math.max(b.width, b.height) + 5;
    svg.setAttribute('viewBox', `${b.x + b.width / 2 - side / 2} ${b.y + b.height / 2 - side / 2} ${side} ${side}`);
    marks.set(fly.accessory, svg.outerHTML);
  }
  return marks.get(fly.accessory);
}

const pct = (n) => `${Math.round(n * 100)}%`;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function ring(value) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${r}" class="fg-track"/>
    <circle cx="50" cy="50" r="${r}" class="fg-arc" style="--c:${c.toFixed(1)};--to:${(c * (1 - value)).toFixed(1)}"/></svg>`;
}

function styleMap(fly) {
  const dots = GUIDE.map((f) => `<button type="button" class="fg-dot ${f.id === fly.id ? 'is-on' : ''}" data-fly-pick="${f.id}" tabindex="-1"
    style="--x:${MAP_SPOTS[f.id].x.toFixed(3)};--y:${MAP_SPOTS[f.id].y.toFixed(3)};--c:${f.hex}" title="${f.name}" aria-label="${f.name}"></button>`).join('');
  return `<div class="fg-map">
    <span class="fg-axis fg-axis--y">Bolder</span>
    <div class="fg-plot">${dots}</div>
    <span class="fg-axis fg-axis--x"><span>Fewer hands</span><span>More hands</span></span>
  </div>`;
}

function card(fly, shot, live) {
  const odds = live?.odds ?? fly.odds;
  const win = live?.chance ?? fly.win;
  const now = live?.played ? `Won ${live.wins} of ${live.played} this match` : '';
  return `
    <section class="fg-hero">
      <b class="fg-no" aria-hidden="true">${String(fly.no).padStart(2, '0')}</b>
      <div class="fg-ghost" aria-hidden="true">${mark(fly)}</div>
      <div class="fg-frame">${shot ? `<img class="fg-shot" src="${shot}" alt="${fly.name}">` : ''}</div>
      <div class="fg-id">
        <span class="fg-mark" aria-hidden="true">${mark(fly)}</span>
        <div><h2 id="fg-name">${fly.name}</h2>
        <p class="fg-nick">${fly.nick}</p></div>
      </div>
    </section>
    <section class="fg-info">
      <p class="fg-about">${esc(fly.about)}</p>
      <div class="fg-big">
        <div class="fg-ring">${ring(win)}<b>${pct(win)}</b></div>
        <div class="fg-fact"><b>${live ? 'Chance this round' : 'Hands won'}</b><span>${live ? 'at this table' : 'in a typical match'}</span></div>
        <div class="fg-odds"><b>${odds.toFixed(1)}×</b><span>${oddsTier(odds)}</span></div>
      </div>
      <ul class="fg-traits">${fly.traits.map((t, i) => `
        <li style="--i:${i}" aria-label="${t.label}: ${t.pips} of 5"><span>${t.label}</span>
          <span class="fg-pips" aria-hidden="true">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= t.pips ? 'on' : ''}" style="--n:${n}"></i>`).join('')}</span>
        </li>`).join('')}</ul>
      ${fly.style === 'copycat' ? '<p class="fg-small">Her traits shift with whoever she copies.</p>' : ''}
      <div class="fg-foot">
        ${styleMap(fly)}
        <p class="fg-small"><b>${fly.styleLabel}</b>${now || live?.note ? `<strong>${esc([now, live.note].filter(Boolean).join(' · '))}</strong>` : live ? 'No hands played yet this match.' : 'Odds are a typical payout in a party match.'}</p>
      </div>
    </section>`;
}

export function mountFlyGuide() {
  const root = document.createElement('div');
  root.className = 'fg';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'fg-name');
  root.innerHTML = `
    <div class="fg-shell">
      <div class="fg-top">
        <p class="fg-title">Fly <em>guide</em></p>
        <p class="fg-clock" data-fg-clock></p>
        <button type="button" class="fg-x" data-fg="close" aria-label="Close fly guide">×</button>
      </div>
      <div class="fg-stage">
        <button type="button" class="fg-nav" data-fg="prev" aria-label="Previous fly">‹</button>
        <article class="fg-card" aria-live="polite"></article>
        <button type="button" class="fg-nav" data-fg="next" aria-label="Next fly">›</button>
      </div>
      <nav class="fg-strip" aria-label="All flies"></nav>
    </div>`;
  document.body.append(root);
  warmPortraits(GUIDE);
  const body = root.querySelector('.fg-card');
  const strip = root.querySelector('.fg-strip');
  const clock = root.querySelector('[data-fg-clock]');
  let shots = new Map();
  let order = GUIDE.map((f) => f.id);
  let current = order[0];
  let ctx = {};
  let opener = null;
  let hideTimer = 0;
  let clockTimer = 0;

  const isOpen = () => root.classList.contains('is-open');

  function show(id) {
    const fly = guideFor(id);
    current = fly.id;
    root.style.setProperty('--fly', fly.hex);
    body.innerHTML = card(fly, shots.get(fly.id), ctx.live?.(fly.id));
    body.classList.remove('is-swap');
    void body.offsetWidth;
    body.classList.add('is-swap');
    for (const b of strip.querySelectorAll('button')) {
      const on = b.dataset.flyPick === fly.id;
      b.setAttribute('aria-current', String(on));
    }
  }

  const move = (d) => { sfx(d > 0 ? 'next' : 'prev'); show(order[(order.indexOf(current) + d + order.length) % order.length]); };

  function tick() {
    const text = ctx.clock?.() || '';
    if (clock.textContent !== text) clock.textContent = text;
  }

  /** `seated` flies come first in the strip. `live(id)` adds match facts; `clock()` returns a status line. */
  function open(id, options = {}) {
    clearTimeout(hideTimer);
    sfx('open');
    ctx = options;
    opener = options.opener || document.activeElement;
    shots = portraitShots();
    const seated = (options.seated || []).filter((s) => GUIDE.some((f) => f.id === s));
    order = [...seated, ...GUIDE.map((f) => f.id).filter((f) => !seated.includes(f))];
    strip.innerHTML = order.map((fid, i) => {
      const f = guideFor(fid);
      return `<button type="button" data-fly-pick="${fid}" style="--c:${f.hex}" class="${seated.includes(fid) ? 'is-seated' : ''}"
        aria-label="${f.name}${seated.includes(fid) ? ', at the table' : ''}">${mark(f)}<span>${f.name}</span></button>`;
    }).join('');
    root.hidden = false;
    body.scrollTop = 0;
    void root.offsetWidth;
    root.classList.add('is-open');
    show(id || order[0]);
    tick();
    clearInterval(clockTimer);
    if (ctx.clock) clockTimer = setInterval(tick, 250);
    root.querySelector('.fg-x').focus({ preventScroll: true });
    fillPortraits(GUIDE, (id, src) => {
      shots = portraitShots();
      if (!isOpen() || current !== id || !src) return;
      const img = body.querySelector('.fg-shot');
      if (img) img.src = src;
      else show(current);
    });
  }

  function close() {
    if (!isOpen()) return;
    root.classList.remove('is-open');
    sfx('close');
    clearInterval(clockTimer);
    hideTimer = setTimeout(() => { root.hidden = true; }, 220);
    const back = typeof opener === 'function' ? opener() : opener;
    back?.focus?.({ preventScroll: true });
    ctx.onClose?.();
    ctx = {};
  }

  root.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-fly-pick]');
    if (pick) { sfx('select'); show(pick.dataset.flyPick); return; }
    const act = e.target.closest('[data-fg]')?.dataset.fg;
    if (act === 'close' || e.target === root || e.target.classList.contains('fg-shell')) close();
    else if (act === 'prev') move(-1);
    else if (act === 'next') move(1);
  });

  let swipe = null;
  body.addEventListener('touchstart', (e) => { swipe = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
  body.addEventListener('touchend', (e) => {
    if (!swipe) return;
    const dx = e.changedTouches[0].clientX - swipe[0];
    const dy = e.changedTouches[0].clientY - swipe[1];
    swipe = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
  });

  // While open, the guide owns the keyboard so game shortcuts stay quiet.
  window.addEventListener('keydown', (e) => {
    if (!isOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); move(1); }
    else if (e.key === 'Tab') {
      const stops = [...root.querySelectorAll('button')].filter((b) => b.tabIndex >= 0 && b.offsetParent);
      const at = stops.indexOf(document.activeElement);
      const to = e.shiftKey ? (at <= 0 ? stops.length - 1 : -1) : (at === stops.length - 1 || at < 0 ? 0 : -1);
      if (to >= 0) { e.preventDefault(); stops[to].focus(); }
    }
  }, true);

  return { open, close, get isOpen() { return isOpen(); } };
}
