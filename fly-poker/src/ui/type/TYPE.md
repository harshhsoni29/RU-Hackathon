# Type for Full Houseflies

The live game uses this system by default. Faces are self-hosted from `tokens.css`.

## Roles

| Role | Face | Use |
| --- | --- | --- |
| Display | **Dela Gothic One** 400, uppercase | Title, street, winner callout, HUD brand |
| Accent | **Bodoni Moda** italic 800 | One or two words: `-flies`, a winner’s name |
| UI / numbers | **Barlow** 400–700 | Body, buttons, labels, pot, stacks, odds |
| Quote | **Source Serif 4** italic 400 | Spoken lines and help copy |
| Code | **Code Zero** | Slashed zeros in raw details |

Small text stays at 14 px or larger, weight 600 or 700. Buttons stay on one line. Numbers use tabular lining figures.

## Scale

Tokens live on `:root` in `tokens.css`: `--type-hero` through `--type-button`, with matching leading, tracking, and measure. Role classes in `type.css` (`.type-hero`, `.type-display`, `.type-label`, `.type-numeral`, `.type-quote`) map onto that scale.

Body measure is about 42 characters. Labels are uppercase with wide tracking. Display lines sit tight (leading under 1).

## Files

| File | Holds |
| --- | --- |
| `src/ui/tokens.css` | `@font-face` and the type tokens |
| `src/ui/type/type.css` | Role classes |
| `src/ui/type/index.js` | `mountType()` at boot |
| `src/ui/type/fonts/` | Dela Gothic One, Bodoni Moda italic, Barlow, Source Serif 4, plus OFL licenses |
