/**
 * Adapts the solo game in main.js to what a party match needs. `deps` hands over
 * main.js internals; this file decides when solo controls and solo betting are off.
 */
import { getPublicState } from '../contract.js';

function call(target, name, ...args) {
  if (typeof target?.[name] !== 'function') return undefined;
  try {
    return Promise.resolve(target[name](...args)).catch(() => {});
  } catch {
    return undefined;
  }
}

export function createPartyGame(deps) {
  const { title, hud, view, betting, winners } = deps;
  let active = false;
  let houseMode = false;
  let solo = null;

  function setSolo(on) {
    call(betting, 'cancelOffer');
    if (typeof betting?.setEnabled === 'function') call(betting, 'setEnabled', on);
    else if (!on) call(betting, 'cancel');
  }

  // A solo settle that lands mid-match must not bring solo betting back.
  call(betting, 'onSettle', () => { if (active && !houseMode) setSolo(false); });

  return {
    get active() { return active; },
    enter({ house = false } = {}) {
      if (active) return;
      solo = { table: deps.getTable(), lineup: deps.getLineup() };
      active = true;
      houseMode = house;
      deps.stopAuto();
      deps.setEntered(true);
      setSolo(house);
      document.documentElement.classList.toggle('party-on', !house);
      document.documentElement.classList.toggle('house-on', house);
      title.root.hidden = true;
      title.root.classList.remove('is-leaving');
      view.controls.autoRotate = false;
      view.controls.reset();
      hud.show();
      hud.setError('');
    },
    seat(flies) {
      deps.closeBrain();
      deps.setLineup(flies);
      winners.clear();
    },
    scout(id) { deps.openBrain?.(id); },
    reframe() {
      view.resize();
      view.controls.reset();
    },
    async show(table, { action = null, deal = false, jump = false, betweenBets = false } = {}) {
      if (!active) return;
      deps.setTable(table);
      if (deal || jump) winners.clear();
      if (jump && table.phase !== 'betting' && !active) {
        for (const w of table.lastSettlement?.winners || []) winners.add(w.id);
      }
      if (action) return deps.animateStep(action);
      const bare = betweenBets && active && table.showcase;
      const state = deps.refresh(bare ? { showcase: null } : null);
      // Refresh and the first frame of a deal/clear run before any await, so the
      // table can be emptied without the party UI waiting on animation.
      if (deal) await deps.animateDeal(state);
      else if (jump) await deps.animateDeal(state, { silent: true });
      if (!active) return;
      return state;
    },
    leave() {
      if (!active) return;
      active = false;
      houseMode = false;
      deps.closeBrain();
      document.documentElement.classList.remove('party-on');
      document.documentElement.classList.remove('house-on');
      deps.setLineup(solo.lineup);
      deps.setTable(solo.table);
      betting?.setLive?.(null);
      winners.clear();
      solo = null;
      deps.setEntered(false);
      hud.root.hidden = true;
      hud.root.classList.remove('is-in');
      title.root.hidden = false;
      view.controls.autoRotate = true;
      setSolo(true);
      const state = deps.refresh();
      deps.animateDeal?.(state, { silent: true });
      view.resize();
    },
    state: () => getPublicState(deps.getTable()),
  };
}
