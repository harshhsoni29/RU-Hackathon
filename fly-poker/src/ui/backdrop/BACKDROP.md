# Poker den

The room around the poker table is a swappable module. The table, flies, cards, chips, and cameras stay put while a new room is built beside the old one.

The default room is a low-poly den: a checkered floor, wave-patterned walls, slatted panelling, a back bar with bottles and stools, a cashier cage, and a few loaded props. The room borrows the UI's deep red and near-black, kept dim. The felt stays green and the flies keep their own colours.

## Files

| File | Holds |
| --- | --- |
| `src/ui/stage.js` | Table, seat, and room measurements. Everything is placed from these. |
| `src/ui/room.js` | Renderer, camera, quality tiers, post-processing, and `createRailView`. |
| `src/ui/world/table.js` | `buildTable()` — oval felt, padded rail, betting line. Felt top is `TABLE.top`. |
| `src/ui/world/framing.js` | Rail and top camera poses for any aspect ratio. |
| `src/ui/world/quality.js` | high / medium / low tiers and the FPS step-down. |
| `src/ui/world/look.js` | Environment map, subtle bloom, light vignette. |
| `src/ui/backdrop/index.js` | The list of backgrounds and the contract each one follows. |
| `src/ui/backdrop/den.js` | The current poker den. |
| `src/ui/backdrop/decor.js` | Lanterns, screens, and seating from CC0 models (`assets/room/decor.glb`), placed per wall and loaded in the background. |
| `src/ui/backdrop/kit.js` | `box`, `shade`, `stage`, and `mergeStatic`. |
| `src/ui/textures.js` | Canvas-drawn textures used by the den. |
| `src/ui/world/motifs.js` | Canvas-drawn felt, wood, and leather for the table. |
| `src/ui/betview.js` | Top view / Table view toggle and the eased camera move. |

## Adding a background

1. Create `src/ui/backdrop/<name>.js` exporting `build(ctx)`.
2. Register it in `BACKDROPS` in `index.js`.
3. Open `http://127.0.0.1:5173/?backdrop=<name>` to preview it. An unknown name logs a warning and loads the default.
4. Set `DEFAULT_BACKDROP` to ship it.

```js
import * as THREE from 'three';

export function build({ root, scene, renderer, refresh }) {
  scene.fog = new THREE.Fog(0x140e0b, 14, 28);
  renderer.toneMappingExposure = 1.18;
  root.add(new THREE.HemisphereLight(0xffd2a8, 0x3a1814, 0.78));
  const m = (color) => new THREE.MeshLambertMaterial({ color });
  return { mats: { wood: m(0x5a3a22), woodDark: m(0x2e1c12), felt: m(0x1f7a4d), leather: m(0x3a2218) } };
}
```

`build` may return `ready` (a Promise). `room.js` waits on it only to refresh shadows.

## Space to keep clear

One unit is roughly a metre, though the table is oversized. Y is up, the floor is y = 0, and the default landscape camera looks from +Z toward −Z. Portrait phones look from +X so the long axis of the table fills the tall screen.

- Table: centred at the origin. Felt top is exactly `TABLE.top` (0.8). Apron ellipse is 5.15 × 3.82.
- Seats: six flies on an ellipse of 6.3 × 5.0 at 225°, 270°, 315°, 0°, 45°, and 135°. Dealer at 180°. Keep about 7.3 × 5.8 clear of props.
- Name tags sit near y ≈ 1.5 and action words near y ≈ 1.8–2.0 above each seat, so keep that band visually quiet.
- The rail camera is fitted every resize so the table, six flies, and dealer sit between `#hud .top` and `#hud .dock`.
- Orbit distance stays between 6.2 and 48 so phone framing can pull back far enough to keep every fly in view. Polar angle stays between 0.28 and 1.38. The title screen slowly rotates the camera.
- Walls sit at `ROOM` (±10.6 × ±9.4), height 20, tall enough that the pulled-back phone camera still sees wall instead of void. Warm wash lights keep every wall readable from the rail cameras. The camera often sits outside the den; `hideCameraWalls` hides the wall the camera is beyond, along with that wall's furniture.
- The ceiling and anything hanging over the table should set `userData.hideFromAbove = true` so Top view can hide them.
- Top view looks straight down. Narrow screens pull that camera higher; fog and the far plane move out to match.

## Limits

- Stay above 24 FPS. Quality starts at high on desktop and medium on a phone, then steps down if FPS stays under 28. It does not step back up. `?quality=high|medium|low` locks a tier.
- Draw calls for the room should stay low. Static opaque meshes are merged per material. `mergeStatic` lives in `kit.js`. Walls stay separate so they can hide.
- Shadows render on demand. Call `refresh()` after changing shadow casters.
- The renderer uses ACES tone mapping. High quality adds a light bloom and vignette. There is no film grain.

## Camera hooks

`createRailView(canvas)` returns `{ renderer, scene, camera, controls, backdrop, anchors, resize, render(time), setQuality, focus }`.

- `#bet-view` reads **Top view** on the rail and **Table view** when overhead.
- Top view calls `setCastTopView` and `setCardView` as before.
- `view.focus(point)` moves the orbit target. Optional for later use.
