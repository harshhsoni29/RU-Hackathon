# Clipping risks

Seats are already on `SEAT` `rx: 3.15`, `rz: 2.2`. Felt is `TABLE.top` `0.78`, `feltRx` `1.92`, `feltRz` `0.96`, crown at `0.805` (cylinder height `0.05`). These notes are not applied. `flies.js` and `room.js` were not edited.

Hole cards no longer use the old oval. `deal.js` `flyAnchor` was ignoring `deps.seats` and falling back to `OVAL_RX` `6` × `OVAL_RZ` `3.2` (`fallbackFly`, nib at 30° lands near `x 5.20`, `z 1.60`). `dealerAnchor` fell back to `z: -3.2`. The page passes `seats[].position`, `seats[].cardAnchor`, `boardAnchor`, and `deck`, not the getter functions. `holeSpot` now parks on `cardAnchor` when that point is present, and `deckPoint` starts from `deps.deck`.

`chips.js` `playChipAnimation` does not remove a stack at the end of a bet. The bet stays in `layer.bets`. Stacks are removed only when `plan.winners.length` is non-zero.

## Cards vs flies

Live hole cards use `cardAnchor` (`feltRx * 0.7` = `1.344`, `feltRz * 0.58` = `0.557`, `y` = `0.81`). Nib’s pivot is at `x 3.15`. The head reaches about `0.52` inward (`fly.group` `z -0.16` plus head `z -0.24` plus skull ~`0.12`), so the face is near `x 2.63`. The card at `x 1.344` is about `1.29` clear of that face.

The leftover path is `holeSpot` when `cardAnchor` is missing. `gap` is `CARD_H + 0.06` = `0.42`. On a seat at `rx 3.15`, the card center would sit at `2.73`, about `0.10` inside the skull front at `2.63`.

- `src/ui/deal.js` `holeSpot`. One line, on that fallback only: `const gap = Math.min(1.2, Math.max(0.7, len - 0.2));`

## Chips under the felt

`chips.js` `flyAnchor` still ignores `deps.seats` and uses the same `6` × `3.2` oval, so stacks miss the cloth (`feltRx` `1.92`). Height is separate: `inFrontOfFly` and `potChipPoint` set `y: pot.y + 0.01`. With no pot getter, `pot.y` is `FELT_Y` `0.8`, so the stack bottom is `0.81`. The felt crown is `0.805`. That is `5mm` of air, not a burial. A `pot.y` of `TABLE.top` (`0.78`) would put the bottom at `0.79`, inside the felt (`0.755`–`0.805`).

- `src/ui/chips.js` `inFrontOfFly`. One line: `y: pot.y + 0.03,`
- `src/ui/chips.js` `potChipPoint`. One line: `y: pot.y + 0.03,`
- `src/ui/chips.js` `flyAnchor`. One line, after the getter miss: read `deps.seats` `position` the way `deal.js` `flyAnchor` does, instead of `fallbackFly` (`OVAL_RX` `6`).

## Brain panel covering the table

`src/ui/brain.js` `.fly-brain` is `position: absolute; inset: 0; min-height: 520px; z-index: 5` with background `rgba(14, 11, 10, 0.94)`. It fills `#brain` in `index.html`: `top: 92px; left: 16px; width: min(360px, 92vw); max-height: calc(100vh - 180px); z-index: 3`. On a 1280px-wide window that is a `360px` opaque slab from `x 16` over the left of the felt (dealer and Vera sit on `-X`). `min-height: 520px` also spills past a short `#brain` box onto the lower table.

- `src/ui/brain.js` `.fly-brain`. One line: `min-height: 0;`
