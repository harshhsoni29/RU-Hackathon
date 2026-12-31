# Multiplayer

Full House-flies has a party mode shaped like Puffer Party: pick a nickname, choose a mode, and play timed rounds with other people or bots.

When the party server is reachable, **Join**, **Host room**, and **Join by code** use that server. Players on different devices can share a room. If the server is down, the lobby says so and rooms fall back to bots or same-device tabs.

- **Join** puts you in an open public lobby for the chosen mode, or opens one.
- **Join by code** enters a room with a 4-letter code or a `?room=CODE` link.
- **Host room** opens a private room.

`party-server.mjs` is the authority. `server.mjs` mounts it at `/party-api` for local play. On Vercel the same code runs as a Function. See `docs/DEPLOY.md`.

## Public table

**Watch the table** on the title screen opens one shared table. `?table=1` does the same. Every visitor sees the same hand, derived from the wall clock. You can join mid-hand and catch the current street. Chip amounts and split bets work as in solo play. Each fly shows how many players are backing it. The visit starts with a fresh balance; **Restart** restores chips when you are broke. The balance lives in `sessionStorage` for that tab only.

Hands run 15 s betting, 18 s play, 6 s result. Hidden tabs poll less often and catch up when they return. A failed poll shows the error on the table bar and keeps trying. Party rooms and solo play are unchanged.

`table-server.mjs` serves `/table-api/now` and `/table-api/bet`. The seed stays hidden until betting locks. Redis holds only the current round's crowd counts.

### Public lobbies

`matchmaking.js` picks at random among public lobbies of the same mode that have fewer than 16 people. Traditional lobbies must not be mid-match; endless ones can be. A public lobby has no owner. It starts by itself after 5 seconds and fills up to 16 players with bots. A player alone in a lobby can start at once, choose when to play again, and pause by hiding the tab. With several people, the next match starts 20 seconds after one ends, and in endless **End run** ends the run for that player only.

## Architecture

```
src/party/index.js      UI controller: screens, events, countdown
src/party/views.js      HTML for each screen
src/party/records.js    personal record kept in localStorage
src/party/playback.js   shows the host's hand on the 3D table
src/party/bridge.js     adapter to main.js; turns solo controls and betting off
        │  intents down, messages up (schema.js)
src/party/transport/    online.js (party server)  |  channel.js (BroadcastChannel)  |  local.js (bots)
        │
src/party/host.js       the authority for one room. No DOM.
src/party/rules.js      pure match rules and PARTY_CONFIG
src/party/engine.js     seeded lineup, match tables and scouting on top of src/contract.js
src/party/bots.js       bot bettors
src/party/clock.js      pausable timers, plus a store clock the server can snapshot
src/party/store.js      memory, file, or Redis room store
```

`main.js` builds a `game` adapter with `createPartyGame()` and calls `mountParty({ title, hud, game })`. The transport and host code load on first use.

**The host keeps its own clock.** When bets lock, the host plays the whole hand headlessly, counts the actions, and schedules settlement. Clients animate the same hand from the same seed and follow that schedule. A client that falls behind skips ahead without animating. A slow or hidden tab cannot stall the room.

**One table per match.** Flies keep what they learn for the whole match. Each round resets their chips, rotates the button and deals from a new seed, so all six always play. The seed is withheld until bets lock. The room carries the seeds of finished rounds, and a late viewer replays them to rebuild the same learning.

**Solo mode.** During a match `html.party-on` hides the solo controls and betting, `main.js` ignores solo input, and `betting.setEnabled(false)` is called if it exists. Leaving restores the solo table and lineup.

## Rules

All numbers live in `PARTY_CONFIG` in `src/party/rules.js`.

- 2 to 24 players start with 1,000 chips. Quick play seats 16, bots included. A match lasts 10 rounds, with a halftime board after round 5.
- Each round every player has 20 seconds to put chips on one or more flies in secret. Locking in is final. Betting closes early once everyone has locked in. When time runs out, chips already down are locked in, and anyone with none down gets a random fly at the standard stake.
- Chips are ¼, ½, 1 and 2 times the standard stake, and a round's total is capped at 2.5 times it. The standard stake is a share of the player's chips. It rises from 10% in round 1 to 13% after halftime and 16% in the final round, with a minimum of 60.
- Odds come from each fly's measured win rate (`FLY_PRIOR`, 120,000 hands in 10-round matches), adjusted for who else is at the table, with a 5% house margin, clamped to 1.5× to 40×. The copycat's odds move toward the flies it is likely to copy.
- A correct pick returns stake × odds. Only the main pot counts. A split pot divides the return by the number of winners.
- **Comeback boost.** From round 3, a player at least 10% behind the median earns extra profit on a win (on the net profit of a split bet), from about 15% up to 50% at 40% behind.
- **No knockouts.** A player who drops below 400 chips is topped back up to 400, except after the final round.
- The richest player after round 10 wins. Ties share a place. Awards go to the most correct picks, the longest shot hit, the biggest climb and the longest streak.
- Someone who joins mid-match watches and plays in the next one.

### Endless mode

Players choose Traditional or Endless in the lobby, and the host can switch in the room. Endless has no round limit, halftime or final round. The standard stake stays at 10%, and the boost and top-up still apply. Newcomers join at the next round with 1,000 chips, and players who leave drop off the board. The host ends the run with **End run**; a round in progress is called off and its stakes returned. Endless stats are kept apart from Traditional ones.

In 300 simulated 16-player matches, the halftime leader won 28% of the time and 16% of winners came from the bottom half. The boost applied to 27% of bets and about 3 players per match were topped up. Winners averaged about 3,460 chips and the median player about 755. Always backing the favourite finished 6.6th on average, random picks 8.4th and always backing the longest shot 10.5th.

The full leaderboard opens from the standings, the halftime and final screens, or the `L` key. It lists every player, scouting notes for each fly, and the player's record on this device.

Default pacing (see `PARTY_CONFIG`): about 1.7 s deal, ~0.82 s per fly action, 1.1 s before the result banner, 5.2 s result hold. Long hands compress toward `handMaxMs` (14 s). `?party=fast` shortens every timer for testing.

## Transport

```js
const t = createTransport('local' | 'channel' | 'online', options);
const { playerId, code, isHost } = await t.join({ nickname, code, host });
const off = t.onMessage((msg) => render(msg));
t.send({ type: 'bet', round: 1, flyId: 'vera' });
t.leave();
```

`pause()` and `resume()` are optional and exist only on the local transport, which pauses when the tab is hidden. The online transport talks to `/party-api`: an event stream for state, POSTs for intents, and a reconnect token in `sessionStorage` so a refresh can sit back down.

Room codes use `ABCDEFGHJKLMNPQRSTUVWXYZ`, leaving out I and O.

## Message schema

Defined and validated in `src/party/schema.js`.

Client to authority:

| type | fields | who |
| --- | --- | --- |
| `start` | none | room owner, from the lobby or the end screen |
| `addBot` | none | room owner, outside a running match |
| `bet` | `round`, and `flyId` or `legs: [{ flyId, stake }]` | any player in the match |
| `slip` | `round`, `legs` | any player in the match; held until lock or timeout |
| `mode` | `mode` | room owner, outside a running match |
| `finish` | none | room owner, in an endless match |
| `skip` | none | the only human in the room, at halftime |

Authority to client. Every message has `v: 1` and `type`.

| type | fields | sent when |
| --- | --- | --- |
| `lobby` | `room` | membership changes before a match |
| `round` | `room` | betting opens, and each time someone locks in |
| `lock` | `room` | betting closes and picks are revealed |
| `settle` | `room` | a round is paid out |
| `end` | `room` | the match is over |
| `error` | `error` | an intent was refused |
| `closed` | `reason` | the room is gone |

Every state message carries the full room as that player may see it, so any single message resyncs a client:

```js
room = {
  code, ownerId, open, online, minPlayers, maxPlayers,
  members: [{ id, name, bot }],
  matchNo, mode, lineup: [flyId], leftMs,
  match: null | {
    mode, round, rounds, phase,      // betting | playing | settled | over; rounds is 0 during an endless run
    halftime, share, nextShare, floor, start, underdogOdds,
    betMs, hurryMs, holdMs, endReason, // endReason: rounds | ended
    odds: [{ id, name, style, chance, odds }],
    players: [{ id, name, bot, bankroll, stake, cap, chips, slip, delta, bet, boost,
                played, peak, hits, streak, bestStreak, bestOdds, bestWin, worstPlace, moved, rescued }],
    standings: [{ id, name, bot, bankroll, delta, place }],
    awards: [{ key, id, name, value }],  // filled when the match is over
    last: null | { round, winners, halftime, rows: [{ id, flyId, legs, stake, paid, bonus, rescue, auto }] },
  },
  seeds: [seed],                     // finished rounds only
  scout: { [flyId]: { note, changed, net, bold | follow } },
  form: { [flyId]: { played, wins, recent } },
  hand: null | { round, seed, actions, seq, dealMs, stepMs, elapsedMs, hash?, handName? },
}
```

While betting is open, other players' `bet` is `{ locked: true }` and `hand` is null. `hash` and `handName` arrive with settlement. Times are relative, so clocks need not agree.

The BroadcastChannel transport wraps these in its own frames (`join`, `intent`, `bye`, `ping`, `msg`, `pong`) on the channel `fly-party-CODE`.

## Determinism and catch-up

The same seed, lineup, and style numbers give identical hands. The engine draws only from its seeded generator, reads no clock, and inspecting a brain does not change play. `test/party-determinism.test.mjs` covers this.

One cross-runtime difference exists: under Node, `createTable` overlays `config/styles.json`, which browsers never load. Party tables always pass `sharedStyles(flies)`, the built-in numbers, so both agree. Solo and simulation defaults are unchanged.

Helpers on `src/contract.js`:

- `table.seq` counts deals plus actions.
- `fastForward(table, seq)` and `replayTable(config, seq)` advance without rendering.
- `snapshotTable(table)` and `hashTable(table)` fingerprint the visible state. The snapshot is for comparison and cannot restore a table by itself.
- `createTable({ button, handNumber })` sets the first button seat and hand number.

`Math.exp`, `Math.log`, `Math.tanh`, and `**` may differ in the last bit between JavaScript engines. Clients compare `hash` after each hand. If it differs, the host's result still decides payouts.

## What the server owns

`host.js`, `rules.js`, and `engine.js` have no DOM dependency and run on the Node server. The server owns:

1. **Rooms.** Code allocation, public matchmaking for Quick play, capacity, expiry, and cleanup.
2. **Identity.** A player id and reconnect token per seat. The `from` field comes from the session, never from the payload.
3. **The clock and phases.** Deadlines, early lock, and settlement timing. Timers are stored as absolute times so another process can tick them.
4. **Seeds.** Generated on the server and kept secret until lock.
5. **Bets and bankrolls.** Every intent is validated. One bet per player per round. Settlement happens only on the server.
6. **The hand.** The engine runs once per room. Clients animate from the seed revealed at lock.
7. **Secrecy.** Each outgoing message is filtered per player, as `publicMatch` does.
8. **Reconnects and late joins.** A refresh sends the saved token and gets the current room. A dropped seat is held for a grace period.
9. **Abuse limits.** Rate-limit intents, cap message size, and filter nicknames.
10. **Shared store.** Memory locally, a file store for two local processes, Redis on Vercel.

## Performance

Measured with `node src/party/bench.mjs` on an Apple Silicon Mac, Node 24, 1,000 hands after warm-up:

| operation | average | p99 | max |
| --- | ---: | ---: | ---: |
| one action (`step`) | 0.016 ms | 0.058 ms | 0.96 ms |
| action that ends a hand | 0.145 ms | 0.43 ms | 0.87 ms |
| whole hand (11.3 actions) | 0.41 ms | 1.14 ms | 3.3 ms |
| `getPublicState` | 0.003 ms | | |
| `getFlyInspection` | 0.018 ms | | |
| `hashTable` | 0.002 ms | | |

**A worker is not warranted.** A whole hand costs about 3% of a 60 fps frame, and live play runs one action every 650 ms. Even a phone ten times slower stays within a few milliseconds per hand. Revisit this only if the engine gains Monte Carlo equity or clients must replay thousands of actions: fast-forwarding 5,000 ticks took 163 ms.

On a server, one core could simulate on the order of 2,000 hands per second. Each `step` also runs a second, frozen copy of the brain for the inspection panel. Skipping that in party play would save some of the cost, but it is not needed now.

Other costs kept low: the countdown updates two text nodes ten times a second and only while betting is open, markup is replaced only when it changes, and leaving a room clears every timer and channel.
