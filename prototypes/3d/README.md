# DankTanks 3D — visual prototype

A standalone three.js concept for a 3D DankTanks client. It does **not** touch the
server or the existing client. It renders mock game state that has the same shape
as `game.createUpdate()`, so the renderer could replace `render.js` later with no
change to the backend.

![Desert](screenshots/01-desert-tactical.jpg)

| | |
|---|---|
| ![Classic](screenshots/02-classic-tactical.jpg) | ![Arctic](screenshots/03-arctic-tactical.jpg) |
| ![Neon](screenshots/04-neon-tactical.jpg) | ![Neon iso](screenshots/06-neon-isometric.jpg) |
| ![Chase cam](screenshots/05-desert-chase-cam.jpg) | ![Skins](screenshots/07-skin-lineup.jpg) |

## Running it

```bash
cd prototypes/3d && npm install          # installs three@0.170.0 locally
cd ../.. && python3 -m http.server 8765  # serve the repo root (the desert texture comes from public/assets)
```

Open `http://localhost:8765/prototypes/3d/index.html`. URL parameters:

| param | values | |
|---|---|---|
| `theme` | `default` `desert` `arctic` `neon` | the 4 existing themes |
| `cam` | `tactical` (default) `chase` `iso` | camera concepts |
| `play` | `1` | WASD + mouse aim + click to fire |
| `scene` | `battle` (default) `lineup` | battle scene, or the skin showcase |
| `freeze` | seconds | deterministic fixed-step render (used for screenshots) |
| `ui` / `proto` | `0` | hide the HUD / hide the prototype switcher |

Screenshots: with the server running, `node prototypes/3d/shoot.js "theme=neon&cam=iso&freeze=3" out.png` (the committed screenshots were then converted to JPEG).

## What's in it

- **Tanks** (`src/tanks.js`): procedural low-poly models for all 8 skins, built in code with canvas textures: camo, stars & stripes, a jack-o'-lantern turret with a glowing face, a pepperoni turret with a breadstick barrel, a cow with horns, ears and a cowbell. Each tank has scrolling treads, a turret that turns on its own, barrel recoil, and body roll and bob. The footprint matches `PLAYER_RADIUS`.
- **Arena** (`src/world.js`): the exact `OBSTACLES` polygons from `constants.js`, extruded to 3D in a different style per theme (chiselled rock, ice with crystals, neon slabs with light strips). The 2D `shadowBlur` glow becomes a ground-glow ribbon. Also: boundary walls, the 100px grid, scenery outside the walls (dunes, ice spires, neon city), and ambient particles (dust, snow, sparks).
- **Effects** (`src/effects.js`): HDR laser bolts with bloom and ember trails; muzzle flash, light flash and smoke; impact sparks (inferred when a bullet disappears); explosions with fireball, shockwave ring, debris and a scorch decal; exhaust smoke whose density depends on HP (as in 2D), plus fire below 40 HP; instanced tread marks; a fresnel/hex shield bubble; a dashed speed ring with streaks; a floating crown with a gold ring and sparkles; spinning 3D pickups with light beams.
- **Camera**: `tactical` keeps the 2D game's screen-aligned controls (W = up) at about a 56° tilt, with look-ahead toward the aim direction. `chase` is a dramatic third-person view. `iso` is an orthographic isometric view.
- **HUD**: the existing DOM UI (leaderboard, score, minimap, notifications) carries over. Names and HP bars are HTML projected from 3D, so text stays crisp.

## Deep-dive findings → integration notes

1. **State contract is 3D-ready.** The client already renders the snapshot interpolated by `getCurrentState()`. `MockGame.getState()` returns the same shape. The 3D client just maps game `(x, y)` → three `(x, height, y)` at 1 unit = 1 px. **No server changes are needed for visuals.**
2. **Mouse aim must change.** `input.js` computes the turret angle with `atan2` from the screen centre, which is wrong under a perspective camera. The prototype ray-casts the mouse onto the barrel-height plane instead (`main.js`, `play=1`). This is the only required input change.
3. **Hull direction snaps 4-way on the server** (`direction = key * PI`). In 3D a hard snap looks jarring, so the client smooths the yaw. The mock bots steer continuously to preview what relaxing that restriction would feel like. Recommended if gameplay allows (8-way or free steering).
4. **Explosions have no id.** The client keys them by position. Bullets only carry `drawAngle`. Both work fine. An explosion `id` would be a nice-to-have.
5. **Build tooling.** three.js ships ES2018+ syntax. The current Webpack 4 + Babel setup needs `node_modules/three` added to babel-loader `include` (or a move to Webpack 5/Vite). Expect about 150 KB gzipped for three plus the addons used.
6. **Performance.** Draw calls are kept low: particles are two GPU point pools, tread marks are one instanced mesh, there are three pooled flash lights, and only one shadow-casting light, whose shadow camera follows the player. On low-end devices, turn off bloom and shadows (a "Low" setting).
7. **Bloom gotcha (found while tuning).** Bright albedo under a strong sun goes over 1.0 in HDR and makes the whole frame bloom (the Arctic and cow skins did). Bloom thresholds are therefore set per theme, and emissives (lasers, neon) are pushed well into HDR so they always glow.

## Suggested path if we go ahead

1. Agree on the look (theme treatment, camera: tactical vs. iso).
2. Add `render3d.js` behind a feature flag. It consumes `getCurrentState()`, and the 2D renderer remains as a fallback.
3. Switch mouse aim to ray-casting; optionally relax the 4-way steering on the server.
4. Optionally replace the procedural tanks with authored glTF models later; the visual hooks stay the same.
