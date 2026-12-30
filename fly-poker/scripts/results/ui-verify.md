# UI verification

URL: http://127.0.0.1:8765/

Checked on a fresh load (`?verify=4`) after the title screen, one deal, Callie's call, and Mani's fold. No import or mount line was changed.

| Check | Result |
| --- | --- |
| Page loads | Pass |
| Flies clear of the table and chairs | Pass |
| Chip higher than the flies | Pass |
| Hole cards in front of the flies | Pass |
| Chips visible on the felt in front of a betting fly | Pass |
| Brain tab is a silhouette with zoom | Pass |
| Emote D is hand-drawn | Pass |
| Five empty bet slots | Pass |

## Notes

- The title card ("Hold'em Den") appears, the boot message is removed, and the console has no module parse error.
- Mani and Callie sit on their cushions with a gap to the rim. Chair backs sit behind them. Vera and Buzz are the same seat setup; the far rail hides their bodies from the camera.
- Chip stands on a tall stool at the dealer end, above the seated flies.
- Hole cards land on the felt in front of each fly. Faces point at that fly: the near cards show their faces to the rail, and the far cards show their backs.
- After Callie calls 10, one chip stack stays in the middle of the felt. No stack is visible in front of Callie.
- The Brain tab draws a point-cloud fly-brain silhouette. The motor section is lit at step 5/5. Scrolling zooms the cloud until the lobes crop. The Circuit tab is still there.
- Mani's fold shows a wobbly painted `D:`, not the page font. Callie's call shows the same kind of painted `:3`.
- The spectator rail has five empty dashed wells (Vera, Buzz, Nib, Callie, Mani) and no bet control. They stay empty after the call.
