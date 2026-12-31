# Balance and gamification

> **Update:** solo now plays 12-hand sessions with fresh stacks each hand, and solo odds come from measured win rates adjusted for who else is at the table (`src/betting/rates.js`). Party win rates were remeasured after the preflop change. The measurements below describe the earlier rules. To remeasure, use `node scripts/balance.mjs` (balance report) and `node scripts/rates.mjs` (solo win rates).

> The party rules have since been replaced by the 10-round match described in `MULTIPLAYER.md`. Party numbers below describe the earlier 6-round knockout format.

Measured with `node scripts/balance.mjs` on the live browser rules: `pickLineup` (Soni always seated), `sharedStyles` / `DEFAULT_STYLES`, stack 1000, blinds 5/10, `house.js` odds and payouts, and party `PARTY_CONFIG`. Default run: seed 1, 21.4 s. `scripts/results/winrates.md` is stale (classic roster, 20,000 stacks, `styles.json` overlay). Node loads that overlay; the browser does not. This note uses the browser numbers.

Play money only. No real-money path.

## Current rules

**Solo table.** Six flies, 1,000 chips, 5/10 blinds. A sit continues until one fly holds every chip. Reset draws a new lineup. Betting uses the in-browser house: start 100,000 cents, min 100, max 25,000, 25% round cap, 5% margin, odds prior 3, history 200, max odds 8.00×. Empty history prices every fly at 5.71×. The UI blocks bets on busted flies. Settlement uses every pot winner in `lastSettlement.winners`, and a split divides the payout.

**Party.** Fresh one-hand table each round, so all six always play and learning does not carry. Quick play is 1 human + 3 bots. Bankroll 1,000, six rounds, stakes 150→500, bust below 50. Odds come from `FLY_PRIOR`, 5% margin, clamp 1.5×–12×. Only the main pot pays. Bots lean favourite or longshot by `nerve`.

## Measured findings

### Solo sit shape (48 games, 2,000-hand cap)

| Measure | Value |
| --- | ---: |
| Games finished / hit cap | 30 / 18 (37.5% unfinished) |
| Hands per game, mean / median | 1,074 / 844 |
| First bust, median / mean hand | 4 / 9.0 |
| Hands with all six still in | 0.84% |
| Hands with a busted seat | 99.2% |
| Heads-up hands | 59.8% |
| Ended preflop (no board) | 83.1% |
| Board shown | 16.9% |
| Showdown | 12.3% |
| Split pots | 0.78% |

A “six-fly” sit is almost entirely short-handed. Most hands never reach a flop.

Hand-win rate is share of pots the fly was dealt into. Game-win and bust rates are among games where that fly sat.

| Fly | Style | Seated | Hand win | Bust | Game win |
| --- | --- | ---: | ---: | ---: | ---: |
| Vera | TAG | 20 | 42.8% | 65.0% | 35.0% |
| Clock | TAG | 16 | 43.8% | 68.8% | 31.3% |
| Hex | trap | 29 | 34.8% | 58.6% | 31.0% |
| Zig | LAG | 21 | 53.7% | 81.0% | 19.1% |
| Pip | glass | 32 | 50.7% | 81.3% | 18.8% |
| Buzz | LAG | 17 | 49.5% | 82.4% | 17.6% |
| Mani | maniac | 25 | 67.9% | 84.0% | 16.0% |
| Soni | copycat | 48 | 38.4% | 77.1% | 14.6% |
| Callie | loose-passive | 25 | 51.2% | 88.0% | 8.0% |
| Rook | nit | 19 | 33.5% | 68.4% | 5.3% |
| Nib | nit | 22 | 36.6% | 59.1% | 0% |
| Moss | loose-passive | 14 | 37.7% | 92.9% | 0% |

Mani wins the most pots he plays and still rarely wins the sit. Nits grind long heads-up stretches and almost never finish first. Game-win samples are small (14–32 seats).

### Solo betting

Typical player: 100,000 cents, 500-cent stake, 140 hands, 90 sessions. Broke = bank below the 100-cent minimum.

While all six still have chips (400 fresh tables, 3,555 hands):

| Strategy | Hit | ROI | Reliable? |
| --- | ---: | ---: | --- |
| Spread all six | 100% | −5.8% | loss |
| Random live fly | 17.5% | −7.9% | loss |
| Favourite (ties random) | 25.7% | +0.1% | no |
| Longshot | 13.6% | −10.0% | loss |
| Back Mani if seated, else favourite | 49.5% | **+114.8%** | **yes** |
| Back a nit if seated | 6.1% | −57.6% | loss |
| Always Soni | 16.8% | −7.6% | loss |

First hand, every fly 5.71×: spread −4.8%. Backing Mani on that first hand returned **+171%** (n=198, SE 0.20; the 95% band is still far above zero). Always-back ROI on those six-live hands: Mani +92.0%, Zig +39.0%, Buzz +21.7%, Callie +19.6%; Rook −58.3%, Nib −56.8%.

Across full 140-hand sessions, after busts the live-seat overround (sum of 1/odds on flies you can still back) averaged **0.825**. Every simple live strategy printed a reliable profit: favourite +21.0%, longshot +33.5%, random +26.1%, spread +21.6%, Mani-if-alive +59.6%. The house still prices six names, including flies that cannot win, so the flies you can back are overpaid.

Broke rates over 140 hands: $5 favourite / random / longshot **0%**; $1 random **0%**; 25%-of-bankroll favourite **23.3%**. A small default chip almost never ruins a short sit. Max-cap betting does.

### Party

3,600 one-hand tables. Measured win rate vs listed `FLY_PRIOR`:

| Fly | Measured win | Listed prior |
| --- | ---: | ---: |
| Mani | 37.9% | 2.31 |
| Zig | 24.2% | 1.44 |
| Callie | 21.2% | 1.27 |
| Moss | 20.5% | 1.25 |
| Buzz | 20.0% | 1.08 |
| Pip | 16.3% | 1.03 |
| Soni | 16.2% | 0.95 |
| Vera | 11.5% | 0.66 |
| Clock | 9.8% | 0.64 |
| Hex | 8.7% | 0.50 |
| Nib | 5.3% | 0.24 |
| Rook | 4.2% | 0.31 |

Order is close. Rook’s prior sits above Nib; the measured rates flip that.

Party hand ROI: favourite +1.0% (not a reliable edge), random −7.8%, longshot **−35.8%**. The 12× cap is the longshot tax: nits win about 4–5% of hands, and 12× cannot pay that back after the margin.

600 Quick-play matches (1 human + 3 bots):

| Human rule | Match win | Top 2 | Bust | Mean place | Mean chips |
| --- | ---: | ---: | ---: | ---: | ---: |
| Favourite | 37% | 70% | 36% | 2.02 | 979 |
| Highest listed prior | 38% | 63% | 35% | 2.04 | 941 |
| Always Soni | 33% | 58% | 45% | 2.24 | 921 |
| Highest measured rate | 30% | 69% | 30% | 2.14 | 850 |
| Longshot | 20% | 37% | 76% | 2.69 | 533 |
| Random | 16% | 55% | 57% | 2.48 | 695 |

Bot match-win rates: Moth 30.2%, Aphid 31.1%, Flea 28.9%, Weevil 28.9%, Tick 26.2%, Wasp 26.2%, Midge 26.2%, Gnat 19.1%. High-nerve favourite bots finish ahead of Gnat.

Comebacks: 67.2% of match winners had been in last place after some earlier round; 49.3% had trailed the leader by at least 300 chips. 29.8% of matches ended early with one player left. Mean knockouts 1.96. Mean rounds 5.89.

## Biggest balance problems

1. **Solo odds ignore who can still win.** After the first bust (median hand 4), dead seats stay in the price. Live-seat overround 0.825. Spread, random, favourite, and longshot all clear +21% ROI over a 140-hand session. Raising `MAX_ODDS` to 20× or setting margin to 0 did not remove that session edge (spread still +21% to +24%).

2. **Opening 5.71× hides a maniac.** On six-live hands, backing Mani returned +115%. Zig, Buzz, and Callie also cleared a reliable plus. Nits returned about −58%. Equal opening odds make “read the fly” unnecessary if the player just clicks the crown.

3. **The sit is the wrong length.** Median 844 hands, 37.5% of games unfinished at 2,000 hands, 83% of hands over preflop, board shown 17% of the time. Learning and showdowns barely appear before the table is heads-up.

4. **Party longshots are overtaxed.** Favourite is roughly fair. Longshot −36%. Refreshing priors to the measured rates did not lift favourite match-win rate (35.3% vs 37% baseline on a smaller override sample). Raising party `maxOdds` to 20 moved longshot hand ROI from −35.8% to −16.6% on 1,200 hands (SE 0.10).

### Parameter changes tested in memory

| Change | Result |
| --- | --- |
| Price only live flies, using party six-max rates renormalized to the live field | Session spread −1.5%, random +0.3%, Mani +1.2%. Favourite −15.4%. Nit still +22.3% because short-handed nits win more than their six-max rate. |
| Drop busted flies from history, keep the same `priceOdds` | Spread still +8.1%. Better than live, not enough. |
| Seed six-live odds from party win rates, keep 8× cap | Mani edge fell from +115% to +25.9%. Spread −15.0%. Party one-hand rates understate Mani’s solo six-live hit rate (44.3%). |
| Party `maxOdds` 20 | Longshot less bad; favourite still ~0. |
| Party measured priors | Favourite match win 35.3% vs measured-rate picker 30.3% on that sample. Listed priors already pick the same favourite most rounds. |

Recommended solo price, not yet a single clean override: seed from **solo** six-live win rates (the opening sample), then after each bust reprice the live field from stacks + those rates, and lift `MAX_ODDS` so a 5% nit is not stuck at 8×. Also stop the 800-hand cash grind: end the sit after a fixed hand count, or rebuy busted flies so the market stays six-handed.

Party: refresh `FLY_PRIOR` from a fresh `balance.mjs` party sample, and raise `maxOdds` to at least 20. Keep one-hand tables; they already make odds readable.

## Gamification

`prod-scale-ideas.md` is right to keep six seats, short windows, play-money bankroll, prestige/highscore, and “information is skill.” Build on that. Do not rebuild the shared-room / Supabase plan here.

Where this note disagrees:

- The live roster is twelve flies, not the classic six. Soni is the only lock.
- A 5% margin is not the edge players actually face. Solo after busts is player-positive; party longshots are worse than −5%.
- Stake-tier unlocks as the main “upgrade” feel like a second currency. Prefer reads, notebooks, and sit scores.
- Props (first fold, Soni’s mentor) are good only after odds stop paying Mani 5.71×.
- Real-money “later” stays off. Play money is the product.

Ideas below assume the odds fixes above. Each one should make watching a fly, or noticing that it learned, change the next bet.

| Pri | Idea | Why it fits | Effort |
| --- | --- | --- | --- |
| 1 | **Sit card, 12 hands.** One lineup, stacks reset or carry by owner choice, score = ROI and correct-pick count. | Median 844-hand sits bury the interesting six-live window (first bust median hand 4). | M |
| 2 | **Scout strip.** Before lock: style, VPIP, last-hand rewire, Soni’s mentor. After settle: “you backed X; they folded / learned Y.” | Learning already exists in the brain panel and is unused at bet time. | M |
| 3 | **Read streak, not cash streak.** Count hands where the pick matched a stated reason (“Mani still in, Soni copying Hex”). | Rewards reading without paying better odds. | S |
| 4 | **Frozen vs live ping.** If a fly’s live action disagrees with its day-one brain, mark it. Optional prop later. | Makes Hebbian drift visible without teaching the math. | M |
| 5 | **Party form, already started.** Host already tracks last-five W/–. Show it. Keep odds fixed so form is a read, not a price move. | Comebacks are common (67% of winners were last at some point); form helps the trailer without a catch-up bonus. | S |
| 6 | **Style quiz between sits.** Three-hand replay: who is the nit? | Onboarding for a rotating 12-fly cast. | S |
| 7 | **Prestige notebook.** Soft restart after broke, keep best sit ROI and a page of reads. | Matches the Dark Room loop in `prod-scale-ideas.md` without a shop. | M |
| 8 | **Soni mentor market, later.** Only after solo odds are honest. | Copycat is the spectacle; today always-Soni is −7.6% on six-live hands. | M |

Skip: loss-chasing rebet prompts, paid odds, cosmetic power, daily FOMO cards, public shame for going broke.

## Open questions for the owner

1. Is solo a cash sit until one fly remains, or a short card (8–12 hands) with a score?
2. When a fly busts, should the house rebuy them, end the sit, or keep playing short-handed with live-only odds?
3. Should solo odds start from measured win rates on hand 1, accepting that the first window is no longer a flat 5.71×?
4. Carry fly learning across a sit (current solo) or freeze it (current party)? Mixing the two is why party Mani wins 37.9% of one-hand tables and solo six-live Mani hits 44.3%.
5. Is party’s 12× cap a deliberate longshot tax, or should nits pay closer to their 4–5% hit rate?
6. Should a typical chip stay $5? At that size, 0% of 140-hand sessions went broke; 25% cap betting broke 23%.
7. How much of the brain panel belongs on the betting rail before it becomes homework?

Rerun: `node scripts/balance.mjs` or `node scripts/balance.mjs --json`. Overrides stay in memory: `--override maxOdds=2000`.
