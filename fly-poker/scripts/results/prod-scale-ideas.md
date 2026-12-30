# Full House-flies — product direction (browser game + shared room)

**Pitch:** Open a tab, join the public fly table, bet with everyone on the same hand, watch the bugs play, cash out or go broke — rinse until you chase a high score or prestige reset.

Grounded in today’s demo: 6 flies (TAG / LAG / nit / calling-station / maniac + Soni), Hebbian/neuromod learning + Insights, fixed-odds “who wins” windows (~10s), NPC crowd, 5% house margin, FastAPI play-money bankroll. **No code or DB changes in this doc.**

Genre north stars (steal loops, not live-ops):
- **A Dark Cave / Dark Room / Paperclips** — load → short decisions → number goes up → soft unlocks; progress saves; account optional for cloud; no battle pass.
- **67 Speed** — instant play, one clear score, leaderboard/PB chase, clipable moments, no signup wall.
- **Krillion / Wordle BR (Squabble)** — many players, **same round at once**, public lobby energy, presence without cosmetics.

---

## 1. Core loop (keep from demo)

```
load page → (auto)join Main Room → bet window opens on shared hand
  → pick a fly + stake → watch flies + crowd → settle → bankroll ticks
  → next hand (or prestige if broke/bored)
```

**Keep as-is (bones are right):**
- Roster identity (style bands, accessories as *character*, not shop SKUs)
- Short Twitch-prediction-shaped windows, chip stakes, skippable countdown, auto-play “!” prompt
- Split-pot dead-heat; honest house edge (`MARGIN_BPS` ~5%)
- Learning legibility: end-of-hand deltas, Soni copycat, Insights “live vs frozen”
- Table always ~6 seats — spectacle stays readable

**Feel target:** 30–90s dopamine cycles; one number that matters (bankroll / session P&L / prestige best); homework = zero.

---

## 2. Multiplayer: one shared table (Krillion / Wordle BR)

**Model:** Not private 1v1 tables. Prefer **one Main Room** (plus overflow rooms if load spikes) where everyone sees the **same flies, same cards, same lock/settle clock**. Your bet is personal; the hand is shared.

| Piece | How it works |
| --- | --- |
| **Shared round sync** | Server owns phase: `betting` → `locked` → `dealing/playing` → `settle` → next. Clients subscribe; late joiners snap to current phase + last settle. |
| **One deal, many tickets** | Hand RNG + fly brains run once per room. N users place independent bets; settlement is deterministic from the shared outcome. |
| **Presence** | Light: live viewer count, “X betting on Buzz,” maybe anonymous bet-share bars. Optional nicknames. No skins, frames, or VIP badges. |
| **Crowd** | Keep NPC liquidity as ambient theater; real users are the social signal. NPCs never move odds. |
| **Anti-cheat (bankroll)** | Server-authoritative balances; bets accepted only in `betting` with stake ≤ balance; idempotent bet IDs; rate limits; no client-trusted P&L. Soft guest bankrolls ok; durable ledger when auth/anon id exists. |
| **Supabase realtime helps** | Broadcast room phase + settle payloads; presence channels; optional Postgres changes on `rounds`/`bets`. Auth optional — anon UUID + RLS still useful for durable bankroll/highscore. Do **not** put deal RNG or odds pricing only on the client. |
| **Scale path** | Main Room → shard to Room 2 when N > soft cap (same rules, different shoe). Shareable room link later; default is auto-join Main. |

**Social (light, optional):** emoji/react on settle, “sharp pick” % bar, shareable hand ticket. Not a chat MMO. Not cosmetics.

---

## 3. Scaling that fits a browser game

**Flies = variety/rotation, not gacha**
- Expand roster for *flavor* (Clock, Tilt Mage, Trap, Glass Cannon…) but **always seat 6**.
- Rotate who sits; no Collection unlock shop, no greyed Balatro binder, no rarity EV.
- Soni stays the only pure copycat.

**Betting — keep simple**
- Core: fixed-odds winner (hand).
- Cheap depth: 1–2 hand props (first fold / Soni copies X) — same shared settle.
- Skip for v1: parlays-as-default, DFS session cards, nightly tournaments-as-live-ops.

**Bankroll / prestige / highscore (the “upgrade” feel)**
- **Score:** session P&L, peak bankroll, correct-pick streak, ROI-capped leaderboard.
- **Stakes as upgrade:** unlock higher chip sizes / auto-play confidence by *playing*, not paying — like incremental unlocks.
- **Prestige/reset:** soft bankruptcy or voluntary “retire stack” → badge/highscore archive + fresh starting chips (Dark Cave sleep/prestige energy, not season pass).
- **Auto-play + stake tiers** = the idle/clicker dopamine without a cosmetic economy.

---

## 4. Explicitly DROP (from older live-service draft)

- Seasons, battle passes, Ghost Mentors as season nostalgia
- Cosmetics shops, seat frames, chip skins, whale cosmetic monetization
- Collection unlock shops / greyed fly binder meta
- Tournaments-as-live-ops / nightly scheduled cards
- Fantasy DFS homework (pick-3 lineups, multi-leg daily grind)
- Pay-for-better-odds or exclusive crushing flies
- Pair-bond P2W synergies framed as economy

---

## 5. Balancing lessons (incremental + viral arcade + shared rounds)

1. **Short dopamine** — hand windows stay ~10s; never make “tonight’s card” the unit of fun.
2. **Readable risk** — one primary market; odds + house edge visible; underdog juice clear.
3. **Soft prestige** — going broke is a restart with a saved highscore, not guilt or rebuy spam.
4. **No homework** — drop in mid-hand as spectator; bet next window; leave anytime.
5. **Shared fairness** — same cards for everyone kills “my shoe vs your shoe” distrust; publish seed/hash at lock, reveal after settle.
6. **Information is skill** — HUD rates + Insights lite; not paywalled solvers.
7. **Crowd without FOMO theater** — presence bars beat countdown-to-season banners.
8. **Anti-chase** — no loss double-or-nothing; auto-rebet only with clear opt-in (prefer after wins).

---

## 6. MVP → v1 (this direction only)

### MVP (after Supabase)
- Persist rounds, bets, bankrolls (anon id fine); optional auth for cloud save
- **Main Room** shared phase sync (realtime) + server-side settle
- Same winner market + visible house edge
- Presence count + simple “bets on fly X” aggregate
- Soft bankruptcy → restart; session highscore stored

### v1
- Overflow rooms / shareable room link
- Stake-tier + auto-play unlocks (play-earned)
- Prestige/reset + global or daily leaderboard (ROI-capped)
- 1–2 props on the shared hand
- Fairness seed reveal; Insights lite (plain language)
- Fly rotation (more archetypes, still 6 seats) — no Collection shop

### Later (only if the loop is sticky)
- Light react/share ticket; Twitch overlay “same room”
- Mentorship prop (who Soni copies) as a market, not an unlock tree
- Real-money: **not** until fairness + responsible-play tooling is boring

---

## 7. Top next features (after Supabase)

1. **Shared Main Room sync** — authoritative phase + one deal for all viewers (realtime broadcast).
2. **Durable bankroll + highscore ledger** — anon or auth; server-trusted stakes; prestige/PB.
3. **Presence + bet aggregates** — who’s in, % on each fly (social without cosmetics).
4. **Stake tiers / auto-play unlocks** — incremental “upgrade” feel from playtime.
5. **Fairness seed reveal + Insights lite** — trust + brand; props only after sync is solid.

Honorable: overflow rooms, one Soni-mentor prop, soft rate limits / anti multi-account farm.

---

## Wait for Supabase vs do now

**Needs DB/realtime:** shared round state, durable bankroll/highscore, presence persistence, anti-abuse, leaderboards, multi-device auth.

**Do in parallel (no DB):** prop pricing from style priors, Insights plain-copy pass, fairness UX mock, room UI (viewer count + bet bars), prestige rules copy, responsible-play copy.

---

## Neuroscience (keep thin)

Surface: flies learn/mood, Soni copies someone, “drift from day-one” bar.  
Hide by default: Hebbian math, octopamine names. Opt-in nerdy Insights panel.
