/** HTML for each party screen. Pure string builders; index.js owns state and events. */
import { PARTY_CONFIG, legsOf, payoutFor } from './rules.js';

const STYLE = {
  'tight-aggressive': 'Picky, bold', 'loose-aggressive': 'Plays a lot', 'tight-passive': 'Cautious',
  'loose-passive': 'Calls often', maniac: 'Wild raiser', copycat: 'Copycat', trap: 'Sets traps', glass: 'High risk',
};

export const NOTE = 'Play online from any device';
export const NOTE_OFFLINE_TABS = 'Game server is offline. Same-device tabs still work';
export const NOTE_OFFLINE_BOTS = 'Game server is offline. Playing bots on this device';
export const lobbyNote = ({ online, rooms } = {}) => (online ? NOTE : rooms ? NOTE_OFFLINE_TABS : NOTE_OFFLINE_BOTS);

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => Number(n).toLocaleString('en-US');
const signed = (n) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(-n)}` : '±0');
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th'}`;
const LAYERS = '<span class="pt-layers" aria-hidden="true"><span></span><span></span><span></span></span>';
const btn = (act, label, kind = '', extra = '') => `<button type="button" class="pt-btn ${kind ? `pt-btn--${kind}` : ''}" data-act="${act}" ${extra}><span>${label}</span></button>`;

const MODE_NAMES = { traditional: 'Traditional', endless: 'Endless' };
const MODE_NOTES = {
  traditional: `${PARTY_CONFIG.rounds} rounds · halftime · most chips at the end wins`,
  endless: 'No round limit · play until you end the run',
};
const isEndless = (match) => match.mode === 'endless';
export const canFinish = (room, me) => isEndless(room.match) && (room.open || room.ownerId === me) && room.match.phase !== 'over' && Boolean(room.match.last);
const roundsText = (n) => `${n} ${n === 1 ? 'round' : 'rounds'}`;

function modePicker(mode, enabled = true) {
  return `
    <div class="pt-modes" role="group" aria-label="Game mode">
      ${Object.entries(MODE_NAMES).map(([key, label]) => `<button type="button" data-act="mode" data-pick="${key}" aria-pressed="${key === mode}" ${enabled ? '' : 'disabled'}>${label}</button>`).join('')}
    </div>
    <p class="pt-note" data-mode-note>${MODE_NOTES[mode]}</p>`;
}

export const modeNote = (mode) => MODE_NOTES[mode];

export function lobbyView({ nick, code, rooms, online = false, mode = 'traditional' }) {
  const invited = Boolean(code);
  const shared = rooms || online;
  const join = shared ? `
    <form class="pt-join" data-form="join">
      <input class="pt-input pt-input--code" name="code" maxlength="4" value="${esc(code || '')}" placeholder="CODE"
        aria-label="Room code" autocomplete="off" autocapitalize="characters" spellcheck="false" />
      <button type="submit" class="pt-btn ${invited ? 'pt-btn--go' : ''}" data-act="join" ${code ? '' : 'disabled'}><span>Join by code</span></button>
    </form>` : '';
  return `
    <div class="pt pt-lobby">
      <div class="pt-lobby-head">
        <h2 class="pt-tag">Party <em>match</em></h2>
        <p class="pt-note" data-party-note>${lobbyNote({ online, rooms })}</p>
      </div>
      ${invited ? `<p class="pt-invite">You're invited to room <b>${esc(code)}</b></p>` : ''}
      <label class="pt-field">
        <span>Name</span>
        <input class="pt-input" data-nick maxlength="14" value="${esc(nick)}" placeholder="Your nickname" autocomplete="nickname" />
      </label>
      ${invited ? join : modePicker(mode)}
      <div class="pt-menu">
        ${btn('quick', 'Join', invited ? '' : 'go', 'aria-label="Join a random lobby"')}
        ${shared ? btn('host', 'Host room') : ''}
      </div>
      ${invited ? '' : join}
      <p class="pt-error" role="alert" data-error-line hidden></p>
    </div>`;
}

export function roomView(room, me) {
  const host = room.ownerId === me;
  const enough = room.members.length >= room.minPlayers;
  const full = room.members.length >= room.maxPlayers;
  return `
    <div class="pt-dialog pt-room" role="dialog" aria-modal="true" aria-labelledby="pt-room-title">
      ${LAYERS}
      <h2 class="pt-title" id="pt-room-title">${room.open ? 'Public <em>lobby</em>' : 'The <em>room</em>'}</h2>
      <div class="pt-code-row">
        <p class="pt-code" data-room-code aria-label="Room code ${esc(room.code)}">${[...room.code].map((c) => `<span aria-hidden="true">${c}</span>`).join('')}</p>
        ${btn('copy', 'Copy link', 'light')}
      </div>
      <p class="pt-link" data-link hidden></p>
      <p class="pt-note">${room.open ? (room.solo ? 'No other players found. Bots will fill the empty seats.' : 'Waiting for more players. Bots fill the empty seats.') : room.online ? 'Send the code or link to a friend.' : 'Open the link in another tab on this device.'}</p>
      <ol class="pt-members">
        ${room.members.map((m, i) => `
          <li class="${m.id === me ? 'is-me' : ''}" style="--i:${i}">
            <b>${esc(m.name)}</b>
            <span>${[m.id === me ? 'You' : '', m.id === room.ownerId ? 'Host' : '', m.bot ? 'Bot' : ''].filter(Boolean).join(' · ')}</span>
          </li>`).join('')}
      </ol>
      ${room.open ? `<p class="pt-note"><b>${MODE_NAMES[room.mode]}</b> · ${MODE_NOTES[room.mode]}</p>` : modePicker(room.mode || 'traditional', host)}
      <p class="pt-note">${num(PARTY_CONFIG.startingBankroll)} chips each</p>
      <p class="pt-error" role="alert" data-error-line hidden></p>
      <div class="pt-row pt-row--end">
        ${btn('leave', 'Leave', 'quiet')}
        ${host ? btn('bot', 'Add bot', '', full ? 'disabled' : '') : ''}
        ${host ? btn('start', 'Start', 'go', enough ? '' : 'disabled') : room.open ? `<p class="pt-wait">Starting in <b data-left></b>s</p>${room.solo ? btn('start', 'Start now', 'go') : ''}` : '<p class="pt-wait">Waiting for the host</p>'}
      </div>
      ${host && !enough ? '<p class="pt-note pt-right">Invite a friend or add a bot to start.</p>' : ''}
    </div>`;
}

function flyName(match, id) {
  return match.odds.find((row) => row.id === id)?.name || id;
}

const pct = (n) => `${Math.round(n * 100)}%`;
const isFinal = (match) => !isEndless(match) && match.round === match.rounds;
const backers = (match, id) => match.players.filter((p) => legsOf(p.bet).some((l) => l.flyId === id)).length;
const people = (n) => `${n} ${n === 1 ? 'player' : 'players'}`;

/** The top rows, plus the viewer's own row when it falls outside them. */
function shortList(match, me, n) {
  const top = match.standings.slice(0, n);
  const mine = match.standings.find((r) => r.id === me);
  return mine && !top.includes(mine) ? [...top, mine] : top;
}

function lookup(match) {
  return {
    byId: Object.fromEntries(match.players.map((p) => [p.id, p])),
    done: match.phase === 'settled' || match.phase === 'over',
  };
}

function statusOf(match, row, p, done) {
  if (match.phase === 'betting') return p.bet ? '<span class="pt-st pt-st--in">Locked</span>' : '<span class="pt-st">Picking</span>';
  if (match.phase === 'playing') return `<span class="pt-st pt-st--pick">${legsOf(p.bet).length > 1 ? `${legsOf(p.bet).length} flies` : esc(flyName(match, p.bet?.flyId))}</span>`;
  return done ? `<span class="pt-st ${row.delta > 0 ? 'pt-st--up' : 'pt-st--down'}">${signed(row.delta)}</span>` : '';
}

function movedOf(p) {
  if (!p.moved) return '';
  return `<span class="pt-moved ${p.moved > 0 ? 'up' : 'down'}" aria-label="${p.moved > 0 ? 'up' : 'down'} ${Math.abs(p.moved)}">${p.moved > 0 ? '▲' : '▼'}${Math.abs(p.moved)}</span>`;
}

export function standingsView(room, me, open) {
  const { match } = room;
  const { byId, done } = lookup(match);
  const mine = match.standings.find((r) => r.id === me);
  const rows = shortList(match, me, 5).map((row, i) => `
      <li class="${row.id === me ? 'is-me' : ''} ${i === 5 ? 'is-apart' : ''}">
        <b class="pt-place">${row.place}</b>
        <span class="pt-name">${esc(row.name)}</span>
        <span class="pt-cash">${num(row.bankroll)}</span>
        ${statusOf(match, row, byId[row.id], done)}
      </li>`).join('');
  const summary = mine ? `${ordinal(mine.place)} · ${num(mine.bankroll)}` : 'Watching';
  return `
    <div class="pt pt-board">
      <div class="pt-board-head">
        <p class="pt-round ${isFinal(match) ? 'is-final' : ''}">${isFinal(match) ? 'Final<span> round</span>' : `<span>Round </span>${match.round}${isEndless(match) ? '' : `<small>/${match.rounds}</small>`}`}</p>
        <button type="button" class="pt-toggle" data-act="board" aria-expanded="${open}" aria-controls="pt-side" aria-label="Open leaderboard. ${summary}"><i aria-hidden="true"></i><span>${summary}</span></button>
        ${canFinish(room, me) ? btn('finish', 'End run', 'quiet') : btn('leave', 'Leave', 'quiet')}
      </div>
      <ol class="pt-standings" aria-label="Top players">${rows}</ol>
      <button type="button" class="pt-all" data-act="board" aria-expanded="${open}" aria-controls="pt-side">All ${match.players.length} players <kbd>L</kbd></button>
    </div>`;
}

/** What the fly guide shows about a seated fly in this match. */
export function guideFacts(room, id) {
  const row = room?.match?.odds.find((o) => o.id === id);
  if (!row) return null;
  const form = room.form?.[id] || { wins: 0, played: 0 };
  const line = scoutLine(room, row);
  return { odds: row.odds, chance: row.chance, wins: form.wins, played: form.played, note: line !== (STYLE[row.style] || row.style) ? line : '' };
}

function scoutLine(room, row) {
  const s = room.scout?.[row.id];
  const style = STYLE[row.style] || row.style;
  if (!s) return style;
  if (s.follow) {
    const [id, share] = Object.entries(s.follow).sort((a, b) => b[1] - a[1])[0] || [];
    return share > 0.24 ? `Copies ${flyName(room.match, id)}` : style;
  }
  if (s.changed) return 'New habit';
  return s.note || style;
}

const formDots = (form) => (form?.recent?.length
  ? `<span class="pt-form" aria-hidden="true">${form.recent.map((r) => `<i class="${r === 'W' ? 'w' : ''}"></i>`).join('')}</span>` : '');

const legName = (match, bet) => {
  const legs = legsOf(bet);
  return legs.length > 1 ? `${flyName(match, legs[0].flyId)} +${legs.length - 1}` : flyName(match, bet?.flyId);
};
/** Total returned if only this fly wins. The boost applies to the profit of the whole slip. */
const paysIf = (odds, stake, total, boost) => {
  const back = payoutFor(odds, stake, 1);
  return back + Math.round(Math.max(0, back - total) * (boost || 0));
};
const isHit = (r) => r.paid > 0 && !(r.legs > 1 && r.paid <= r.stake);

/** `slip` is the viewer's unlocked bet: { chip, legs: { [flyId]: stake } }. */
export function dockView(room, me, slip = { chip: 0, legs: {} }) {
  const { match } = room;
  const mine = match.players.find((p) => p.id === me);
  const count = match.players.length;
  const locked = match.players.filter((p) => p.bet).length;
  const boost = mine?.boost ? `<span class="pt-boost">Boost +${pct(mine.boost)}</span>` : '';

  if (match.phase === 'betting') {
    const canPick = Boolean(mine && !mine.bet);
    const on = mine?.bet ? Object.fromEntries(legsOf(mine.bet).map((l) => [l.flyId, l.stake])) : canPick ? slip.legs : {};
    const total = Object.values(on).reduce((t, v) => t + v, 0);
    const roomLeft = canPick ? mine.cap - total : 0;
    const add = Math.min(slip.chip, roomLeft);
    const head = !mine ? 'Watching <em>this one</em>'
      : mine.bet ? `Locked on <em>${esc(legName(match, mine.bet))}</em>`
      : isFinal(match) ? 'Final <em>round</em>' : 'Back a <em>fly</em>';
    const sub = !mine ? (isEndless(match) ? 'You join next round.' : 'You play in the next match.')
      : mine.bet ? `<b>${num(total)}</b> down · ${locked}/${count} locked`
      : `<b>${num(total)}</b> of ${num(mine.cap)} max · ${roomLeft <= 0 ? 'limit hit' : `${locked}/${count} locked`}`;
    return `
      <div class="pt-dock-head">
        <h2 class="pt-call">${head}</h2>
        <p class="pt-sub">${sub} ${boost}</p>
        <p class="pt-timer" data-timer role="timer"><span data-hurry></span><b data-secs></b></p>
      </div>
      <div class="pt-fuse" aria-hidden="true"><span data-fuse></span></div>
      ${mine ? `<div class="pt-slip">
        <div class="pt-chips" role="group" aria-label="Chip size">
          ${mine.chips.map((c) => `<button type="button" data-act="chip" data-pick="${c}" aria-pressed="${c === slip.chip}" aria-label="${c} chip" ${canPick ? '' : 'disabled'}>${num(c)}</button>`).join('')}
        </div>
        <div class="pt-amount" role="group" aria-label="Custom amount">
          <span class="pt-amount-label" aria-hidden="true">Per tap</span>
          <input class="pt-input" data-amount inputmode="numeric" autocomplete="off" maxlength="6" value="${slip.chip}" aria-label="Amount to add" ${canPick ? '' : 'disabled'} />
          <input type="range" data-amount-range min="${Math.min(5, mine.cap)}" max="${mine.cap}" step="${mine.cap % 5 ? 1 : 5}" value="${slip.chip}" style="--k:${Math.min(100, (slip.chip / mine.cap) * 100).toFixed(1)}%" aria-label="Amount slider" ${canPick ? '' : 'disabled'} />
          <div class="pt-chips pt-scale">
            <button type="button" data-act="scale" data-pick="half" aria-label="Halve the amount" ${canPick && slip.chip > 1 ? '' : 'disabled'}>½</button>
            <button type="button" data-act="scale" data-pick="double" aria-label="Double the amount" ${canPick && slip.chip < mine.cap ? '' : 'disabled'}>2×</button>
            <button type="button" data-act="scale" data-pick="max" aria-label="Set the amount to everything left" ${canPick && roomLeft > 0 ? '' : 'disabled'}>Max</button>
          </div>
        </div>
        <p class="pt-bank"><span>Bank</span> <b>${num(mine.bankroll - total)}</b></p>
        <div class="pt-slip-acts">
          ${btn('clear', 'Clear', 'quiet', canPick && total ? '' : 'disabled')}
          ${btn('lockin', mine.bet ? 'Locked' : 'Lock in', 'go', canPick && total ? '' : 'disabled')}
        </div>
      </div>` : ''}
      <div class="pt-flies">
        ${match.odds.map((row, i) => {
          const form = room.form?.[row.id];
          const line = scoutLine(room, row);
          const fresh = line !== (STYLE[row.style] || row.style);
          const wins = form?.played ? `, won ${form.wins} of ${form.played}` : '';
          const put = on[row.id] || 0;
          const pays = put ? paysIf(row.odds, put, total, mine.boost) : 0;
          return `
          <div class="pt-pick ${put ? 'is-on' : ''}">
          <button type="button" class="pt-fly ${put ? 'is-on' : ''}" style="--i:${i}" data-act="bet" data-pick="${esc(row.id)}"
            ${canPick ? '' : 'disabled'} ${canPick && add <= 0 ? 'aria-disabled="true"' : ''} aria-label="${esc(row.name)}, ${esc(line)}${wins}, pays ${row.odds.toFixed(1)} times${put ? `, ${put} down` : ''}${canPick && add > 0 ? `. Add ${add}` : ''}">
            <span class="pt-fly-name">${esc(row.name)}</span>
            <span class="pt-fly-row"><span class="pt-fly-odds">${row.odds.toFixed(1)}×</span>${put ? `<b class="pt-put">${num(put)}</b>` : formDots(form)}</span>
            <span class="pt-fly-meta ${fresh && !put ? 'is-new' : ''}">${put ? `Pays ${num(pays)}` : esc(line)}</span>
          </button>
          ${canPick && put ? `<button type="button" class="pt-less" data-act="less" data-pick="${esc(row.id)}" aria-label="Take ${Math.min(slip.chip, put)} off ${esc(row.name)}">−</button>` : ''}
          </div>`;
        }).join('')}
      </div>`;
  }

  if (match.phase === 'playing') {
    const bet = mine?.bet;
    const legs = legsOf(bet);
    const oddsOf = (id) => match.odds.find((o) => o.id === id).odds;
    const text = !bet
      ? `<h2 class="pt-call">Just <em>watching</em></h2><p class="pt-sub">${people(count)} in</p>`
      : legs.length > 1
        ? `<h2 class="pt-call">Split on <em>${legs.length} flies</em></h2>
         <p class="pt-sub">${legs.map((l) => `${esc(flyName(match, l.flyId))} <b>${num(l.stake)}</b>`).join(' · ')}</p>`
        : `<h2 class="pt-call">${bet.auto ? 'Auto pick: ' : 'Riding '}<em>${esc(flyName(match, bet.flyId))}</em></h2>
         <p class="pt-sub"><b>${num(bet.stake)}</b> at ${oddsOf(bet.flyId).toFixed(1)}× pays <b>${num(payoutFor(oddsOf(bet.flyId), bet.stake, 1, mine.boost))}</b></p>`;
    const crowd = match.odds.map((o) => {
      const n = backers(match, o.id);
      return `<li class="${legs.some((l) => l.flyId === o.id) ? 'is-me' : ''}" style="--k:${n / count}"><span>${esc(o.name)}</span><b>${n}</b></li>`;
    }).join('');
    return `<div class="pt-dock-head pt-dock-head--slim">${text}</div><ol class="pt-crowd" aria-label="Players backing each fly">${crowd}</ol>`;
  }

  const res = match.last?.rows.find((r) => r.id === me);
  if (!res) return `<div class="pt-dock-head pt-dock-head--slim"><h2 class="pt-call">Round ${match.round} <em>done</em></h2></div>`;
  const won = isHit(res);
  const odds = match.odds.find((o) => o.id === res.flyId).odds;
  const place = match.standings.find((r) => r.id === me).place;
  const head = !won ? (res.paid > 0 ? 'Partly <em>covered</em>' : 'Bad <em>call</em>')
    : odds >= match.underdogOdds ? 'Long shot <em>hit</em>'
    : mine.streak > 1 ? `${mine.streak} in a <em>row</em>` : 'You <em>called it</em>';
  const extra = [
    res.bonus ? `includes <b>+${num(res.bonus)}</b> boost` : '',
    res.rescue ? `topped up <b>+${num(res.rescue)}</b>` : '',
  ].filter(Boolean).map((t) => ` · ${t}`).join('');
  return `
    <div class="pt-dock-head pt-dock-head--slim ${won ? 'is-win' : 'is-loss'}">
      <h2 class="pt-call">${head}</h2>
      <p class="pt-delta">${signed(mine.delta)}</p>
      <p class="pt-sub"><b>${num(mine.bankroll)}</b> chips · ${ordinal(place)} ${movedOf(mine)}${extra}</p>
    </div>`;
}

export function callView(room) {
  const { match, hand } = room;
  if (match.phase === 'betting' && isFinal(match)) {
    return `<div class="pt-callout pt-callout--flash"><p class="pt-callout-kicker">Round ${match.round} of ${match.rounds}</p><p class="pt-callout-name">Final round</p></div>`;
  }
  if (!match.last || match.endReason === 'ended' || (match.phase !== 'settled' && match.phase !== 'over')) return '';
  const names = match.last.winners.map((id) => esc(flyName(match, id))).join(' & ');
  const hits = match.last.rows.filter(isHit).length;
  return `
    <div class="pt-callout">
      <p class="pt-callout-kicker">${match.last.winners.length > 1 ? 'Split pot' : 'Takes the pot'}</p>
      <p class="pt-callout-name">${names}</p>
      <p class="pt-callout-hand">${esc(hand?.handName || 'everyone else folded')}</p>
      <p class="pt-ko"><b>${hits}</b> of ${match.last.rows.length} called it</p>
    </div>`;
}

function listRows(match, rows, me) {
  const { byId } = lookup(match);
  return rows.map((row, i) => `
    <li class="${row.id === me ? 'is-me' : ''} ${row.place === 1 ? 'is-top' : ''}" style="--i:${i}">
      <b class="pt-place">${row.place}</b>
      <span class="pt-name">${esc(row.name)}${row.id === me ? ' <small>you</small>' : ''}</span>
      ${movedOf(byId[row.id])}
      <span class="pt-cash">${num(row.bankroll)}</span>
    </li>`).join('');
}

export function halftimeView(room, me) {
  const { match } = room;
  const top = match.standings.filter((r) => r.place === 1);
  const mine = match.standings.find((r) => r.id === me);
  const lead = top.length > 1 ? `${top.slice(0, 2).map((r) => esc(r.name)).join(' & ')} share the lead`
    : top[0].id === me ? 'You lead' : `${esc(top[0].name)} leads`;
  const alone = room.members.filter((m) => !m.bot).length === 1;
  const left = match.rounds - match.round;
  return `
    <div class="pt-dialog pt-half" role="dialog" aria-modal="true" aria-labelledby="pt-half-title">
      ${LAYERS}
      <h2 class="pt-title" id="pt-half-title">Half <em>time</em></h2>
      <p class="pt-why">${lead} with ${num(top[0].bankroll)} chips.${mine && mine.place > 1 ? ` You're ${ordinal(mine.place)}, ${num(top[0].bankroll - mine.bankroll)} behind.` : ''}</p>
      <ol class="pt-final">${listRows(match, shortList(match, me, 5), me)}</ol>
      <p class="pt-note">${left} ${left === 1 ? 'round' : 'rounds'} left.${match.nextShare > match.share ? ` Bet limits rise from ${pct(match.share * PARTY_CONFIG.maxStakeTimes)} to ${pct(match.nextShare * PARTY_CONFIG.maxStakeTimes)}.` : ''} Players behind the pack earn a comeback boost on wins.</p>
      <div class="pt-row pt-row--end">
        <p class="pt-wait">Next in <b data-left></b>s</p>
        ${btn('board', 'Full board', 'quiet')}
        ${alone ? btn('skip', 'Continue', 'go') : ''}
      </div>
    </div>`;
}

const AWARDS = {
  reads: ['Sharpest eye', (v) => `${v} correct picks`],
  longshot: ['Long shot', (v) => `hit at ${v.toFixed(1)}×`],
  comeback: ['Comeback', (v) => `climbed ${v} places`],
  streak: ['Hot streak', (v) => `${v} wins in a row`],
};

export function endView(room, me, record) {
  const { match } = room;
  const host = room.ownerId === me;
  const top = match.standings.filter((r) => r.place === 1);
  const mine = match.standings.find((r) => r.id === me);
  const p = match.players.find((r) => r.id === me);
  const iWon = top.some((r) => r.id === me);
  const title = iWon ? (top.length > 1 ? 'Shared <em>win</em>' : 'You <em>win</em>')
    : mine ? `You placed <em>${ordinal(mine.place)}</em>` : 'Match <em>over</em>';
  const why = `${iWon && top.length === 1 ? 'Most chips' : `${top.slice(0, 3).map((r) => esc(r.name)).join(' & ')} ${top.length > 1 ? 'tie for the win' : 'wins'}`} after ${roundsText(match.rounds)}.`;
  const podium = match.standings.slice(0, 3).map((row, i) => `
    <li class="p${i + 1} ${row.id === me ? 'is-me' : ''}">
      <span class="pt-name">${esc(row.name)}</span>
      <span class="pt-cash">${num(row.bankroll)}</span>
      <b class="pt-step">${row.place}</b>
    </li>`).join('');
  const endless = isEndless(match);
  const best = record && mine && (endless ? record.endless.runs > 1 && p.peak >= record.endless.peak : record.matches > 1 && mine.bankroll >= record.bestChips);
  return `
    <div class="pt-dialog pt-end" role="dialog" aria-modal="true" aria-labelledby="pt-end-title">
      ${LAYERS}
      <h2 class="pt-title" id="pt-end-title">${title}</h2>
      <p class="pt-why">${why}</p>
      <ol class="pt-podium" aria-label="Podium">${podium}</ol>
      ${p ? `<p class="pt-mine"><b>${num(mine.bankroll)}</b> chips · <b>${p.hits}/${p.played ?? match.rounds}</b> correct picks${endless ? ` · peak <b>${num(p.peak)}</b>` : ''}${best ? ' · <span class="pt-boost">New personal best</span>' : ''}</p>` : ''}
      ${match.awards.length ? `<ol class="pt-awards">${match.awards.map((a) => `
        <li class="${a.id === me ? 'is-me' : ''}"><b>${AWARDS[a.key][0]}</b><span>${esc(a.name)}</span><small>${AWARDS[a.key][1](a.value)}</small></li>`).join('')}</ol>` : ''}
      <p class="pt-error" role="alert" data-error-line hidden></p>
      <div class="pt-row pt-row--end">
        ${btn('leave', 'Leave', 'quiet')}
        ${btn('board', 'Full board', 'quiet')}
        ${host || room.solo ? btn('start', 'Play again', 'go')
          : !room.open ? '<p class="pt-wait">Host can start a rematch</p>'
          : endless ? btn('again', 'Find another', 'go')
          : '<p class="pt-wait">Next match in <b data-left></b>s</p>'}
      </div>
    </div>`;
}

/* ---------- sidebar ---------- */

export const TABS = [['board', 'Players'], ['flies', 'Flies'], ['record', 'Record']];

export function sideShell() {
  return `
    <div class="pt-side-head">
      <h2 class="pt-title" id="pt-side-title">Leader<em>board</em></h2>
      <button type="button" class="pt-x" data-act="close" aria-label="Close leaderboard">×</button>
    </div>
    <div class="pt-tabs" role="tablist" aria-label="Leaderboard sections">
      ${TABS.map(([key, label]) => `<button type="button" role="tab" id="pt-tab-${key}" data-act="tab" data-pick="${key}" aria-controls="pt-side-body">${label}</button>`).join('')}
    </div>
    <div class="pt-side-body" id="pt-side-body" role="tabpanel" tabindex="0"></div>
    <div class="pt-side-foot"><p class="pt-wait" data-side-clock></p><div class="pt-side-tools">${btn('guide', 'Fly guide', 'light', 'aria-haspopup="dialog"')}<button type="button" class="sound-btn" data-sound aria-label="Sound effects"></button></div><div class="pt-row">${btn('finish', 'End run', '', 'hidden')}${btn('leave', 'Leave match', 'quiet')}</div></div>`;
}

function boardTab(match, me) {
  const { byId, done } = lookup(match);
  return `
    <p class="pt-note">${people(match.players.length)} · ${isEndless(match) ? `endless · round ${match.round}` : `round ${match.round} of ${match.rounds}`}</p>
    <ol class="pt-full">
      ${match.standings.map((row) => {
        const p = byId[row.id];
        return `<li class="${row.id === me ? 'is-me' : ''}">
          <b class="pt-place">${row.place}</b>
          <span class="pt-name">${esc(row.name)}${row.id === me ? ' <small>you</small>' : row.bot ? ' <small>bot</small>' : ''}
            <small class="pt-more">${p.hits} correct${p.streak > 1 ? ` · ${p.streak} in a row` : ''}${p.boost && !done ? ` · boost +${pct(p.boost)}` : ''}</small></span>
          <span class="pt-cash">${num(row.bankroll)} ${done ? movedOf(p) : ''}${statusOf(match, row, p, done)}</span>
        </li>`;
      }).join('')}
    </ol>
    <p class="pt-note">Fall behind the pack and wins pay up to ${pct(PARTY_CONFIG.boostMax)} extra. Drop under ${num(match.floor)} chips and you're topped back up.</p>`;
}

function fliesTab(room) {
  const { match } = room;
  return `<ol class="pt-scout">${match.odds.map((row) => {
    const form = room.form?.[row.id] || { wins: 0, played: 0 };
    const line = scoutLine(room, row);
    const style = STYLE[row.style] || row.style;
    return `<li>
      <div><b class="pt-fly-name">${esc(row.name)}</b><span class="pt-fly-odds">${row.odds.toFixed(1)}×</span></div>
      <p>${esc(style)} · ${form.played ? `won ${form.wins} of ${form.played} ${formDots(form)}` : 'no hands yet'}</p>
      ${line !== style ? `<p class="is-new">${esc(line)}</p>` : ''}
      ${match.phase === 'playing' ? `<p>${people(backers(match, row.id))} backing</p>` : ''}
      <div class="pt-scout-acts">
        <button type="button" class="pt-link-btn" data-act="guide" data-pick="${esc(row.id)}" aria-haspopup="dialog" aria-label="Open ${esc(row.name)}'s fly guide">Guide</button>
        ${match.phase === 'over' || (match.phase === 'settled' && match.last?.halftime) ? '' : `<button type="button" class="pt-link-btn" data-act="brain" data-pick="${esc(row.id)}" aria-label="Open ${esc(row.name)}'s brain">Open brain</button>`}
      </div>
    </li>`;
  }).join('')}</ol>`;
}

const cellsHtml = (cells) => `<dl class="pt-record">${cells.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
const times = (n) => (n ? `${n.toFixed(1)}×` : '—');

function recordTab(r) {
  const e = r.endless || {};
  if (!r.matches && !e.runs) return '<p class="pt-note">Finish a match or an endless run to start your record. It stays on this device.</p>';
  const endless = e.runs ? `<h3 class="pt-head">Endless</h3>${cellsHtml([
    ['Runs', num(e.runs)], ['Rounds played', num(e.rounds)], ['Longest run', num(e.longest)],
    ['Peak chips', num(e.peak)], ['Best streak', num(e.bestStreak)],
    ['Correct picks', pct(e.hits / Math.max(1, e.rounds))], ['Longest hit', times(e.bestOdds)],
  ])}` : '';
  return `${r.matches ? traditionalRecord(r, e.runs) : ''}${endless}<p class="pt-note">Saved on this device.</p>`;
}

function traditionalRecord(r, titled) {
  const cells = [
    ['Matches', num(r.matches)], ['Wins', num(r.wins)], ['Top 3', num(r.podiums)],
    ['Best finish', ordinal(r.bestPlace)], ['Most chips', num(r.bestChips)],
    ['Correct picks', pct(r.hits / Math.max(1, r.picks))],
    ['Longest hit', r.bestOdds ? `${r.bestOdds.toFixed(1)}×` : '—'],
  ];
  const won = Object.entries(r.awards).filter(([k]) => AWARDS[k]);
  return `
    ${titled ? '<h3 class="pt-head">Traditional</h3>' : ''}${cellsHtml(cells)}
    ${won.length ? `<ol class="pt-awards">${won.map(([k, v]) => `<li><b>${AWARDS[k][0]}</b><span>×${v}</span></li>`).join('')}</ol>` : ''}
    `;
}

export function sideView(room, me, tab, record) {
  if (tab === 'flies') return fliesTab(room);
  if (tab === 'record') return recordTab(record);
  return boardTab(room.match, me);
}
