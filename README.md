# Kinema

Kinema is a browser-native third-person platformer framework built with TypeScript, Three.js (WebGPU), Rapier, navcat, Tone.js, and Vite. It ships a toy-box sandbox that shows every system working together: creatures that path-find and can be stomped, warp rings with live portal views, bounce pads, vehicles, and physics toys. An in-browser level editor is included. Play it first, then take the pieces you need for your own game.

**Why this repo is worth opening:**

- A tuned floating-capsule controller with coyote time, jump buffering, apex hang, double jump, ladders, ropes, and grab/carry/throw.
- Game feel out of the box: hitstop, FOV punch, camera trauma, squash and stretch, particles, procedural SFX, and an adaptive music score.
- Runs across devices: graphics profile picked on first run, dynamic resolution, WebGL fallback, touch and gamepad input.
- Modular runtime systems talk over a typed event bus, backed by unit tests, browser tests, linting, and a production build.

![Sky Garden Run: the hero at the first checkpoint, the creature garden beyond](docs/readme/sky-garden-landing.webp)

## In-Game Snapshots

Every image here is the running game, captured at 1600x900 on the WebGPU renderer.

| Sky Garden Run | The creature garden |
|---|---|
| ![The start gate of Sky Garden Run](docs/readme/sky-garden-run.webp) | ![Chompers closing in on the hero in the meadow](docs/readme/sky-garden-meadow.webp) |
| A designed three-act level: stepping stones, a crate puzzle, a rope swing, lifts, a ladder tower, and a chain of bounce pads up to the summit. | Chompers patrol and chase through meadows that roll with the wind and part around the hero's feet. |

| Creature Garden station | Warp Rings |
|---|---|
| ![Creature Garden station](docs/readme/station-creature-garden.webp) | ![Warp Rings station](docs/readme/station-warp-rings.webp) |
| Critters wander and flee on a navmesh. Stomp a chomper to flatten it, or bounce off the mushroom caps. | Paired rings render a live view of the other side. Walk, fall, or get launched through and your momentum carries over. |

| Vehicles | Level editor |
|---|---|
| ![Driving the wind-up buggy](docs/readme/station-vehicles.webp) | ![The level editor on its starter scene](docs/readme/level-editor.webp) |
| A wind-up buggy and a hover drone, both driveable and both modelled in code. | A new level opens on a playable starter scene; the palette has build, play, nature, prop, and creature pieces. |

![The showcase corridor from above: fourteen feature stations in a row](docs/readme/showcase-overview.webp)

![Kinema main menu](docs/readme/main-menu.webp)

## Use Kinema when you want to...

| Goal | Kinema gives you |
|---|---|
| Prototype a third-person platformer | Movement, jumping, crouching, ladders, ropes, camera follow, and interaction-ready physics |
| Add enemies and ambient life | Navmesh crowds with wander, flee, patrol, and chase behaviours, stomps, and contact damage |
| Make it feel good | Hitstop, FOV punch, camera trauma, squash and stretch, particle bursts, drop shadows, and audio feedback |
| Ship to many devices | Auto graphics profile, dynamic resolution, WebGPU with a WebGL fallback, touch and gamepad controls |
| Build and test levels | An in-browser editor: click-to-place pieces, coins, checkpoints, hazards and a goal, gizmos, undo/redo, and one key to play what you built |
| Study a modular game architecture | Runtime systems, a typed event bus, and clear domains for gameplay, rendering, input, audio, editor, and UI |

## What You Can Explore In 5 Minutes

1. Run the app and click `Play` to walk the full showcase corridor.
2. Open `Levels` and play **Sky Garden Run**, a three-act course: stepping stones, a crate puzzle, a rope swing and a creature garden; then spikes, lifts, a ramp run, a crouch tunnel and an elevator; then a ladder tower and a chain of bounce pads up to the summit beacon. Five checkpoint flags, three hidden big coins, and a results card with three medals at the end.
3. Pick any card under **Feature demos** to load a single station.
4. In the Creature Garden, stomp a chomper, then press `T` to send a critter somewhere and `N` to see the navmesh.
5. In Warp Rings, walk through a doorway ring, drop into the floor ring, or stand in front of the cannon.
6. Click `Create Level`, place a few blocks, coins and a goal, then press `F1` to play it and `F1` again to keep building.

```mermaid
flowchart LR
  A["npm ci"] --> B["npm run dev"]
  B --> C["Open the main menu"]
  C --> D["Play the full showcase"]
  C --> E["Levels: pick a feature demo"]
  C --> F["Create a level"]
  F --> G["Place pieces or import GLBs"]
  G --> H["F1: play it, F1: back to editing"]
```

## Core Highlights

| Area | Highlights |
|---|---|
| Character | Dynamic floating-capsule controller with coyote time, jump buffering, apex hang, double jump, crouch, ladders, ropes, and grab/carry/throw |
| Hero | An original wind-up toy robot built in code on the animation rig: a face screen that blinks and reacts, idle fidgets, a victory dance |
| Creatures and AI | navcat navmesh crowds; critters wander and flee, chompers patrol, chase, and can be stomped flat |
| Portals | Warp ring pairs with off-axis live portal views, momentum-preserving transfer, a floor and ceiling loop, and a ball cannon |
| Toys | Data-driven bounce pads (`userData.bouncePad`), springy mushrooms, a trampoline, boost pads, and moving platforms |
| Vehicles | Driveable wind-up buggy and ring-guarded hover drone, both modelled in code (`vehicleModels.ts`) |
| World | Sky Garden Run (a designed three-act level), a showcase corridor with 14 feature stations, and a garden kit of island undersides, swaying trees and flowers, gates and balloons, lawns that roll with the wind and part around the hero, and sign plaques that stay sharp from across a station |
| Game flow | Checkpoint flags, objectives, hearts that refill at the last flag, coin magnet, and a level-clear results card |
| Juice | Particle pools, hitstop, FOV punch, camera trauma, spring-driven squash and stretch, shared easing curves, and a blob drop shadow |
| Audio | Procedural Tone.js SFX and a layered music score that follows gameplay intensity |
| Rendering | WebGPU-first with WebGL fallback, three graphics profiles, dynamic resolution, GTAO, SSR, bloom, SMAA/FXAA, LUT grading, and HDR environments |
| Editor | Click-to-place build and gameplay pieces, GLB import, transform gizmo, scene list, inspector, undo/redo, save, open, export, and instant play |
| Input | Keyboard and mouse, gamepad, and mobile touch controls |
| Tooling | Vitest unit tests, Playwright browser tests, Biome linting, and a device-class frame-rate script |

## Quick Start

### Requirements

- Node.js 20.19+ or 22.12+
- npm 10+
- A modern browser. Chrome or Edge is best for the full WebGPU path. Safari and Apple mobile browsers automatically use the compatibility renderer.

### Install and run

```bash
npm ci
npm run dev
```

Open `http://localhost:5173`.

### First run checklist

1. Click `Play` to load the procedural showcase, or `Levels` to pick one feature demo.
2. Click the canvas to engage pointer lock and audio.
3. Back in the main menu, click `Create Level` to open the editor on a new level.
4. Press `F1` in the editor to play the level, and `F1` again to return to editing.
5. Press `` ` `` to open the debug panel.

## Build On Kinema

Most gameplay lives in runtime systems: classes that implement `RuntimeSystem` (`src/core/RuntimeSystem.ts`) and are registered in `src/Game.ts`. Each system gets level setup and teardown hooks plus fixed-step and per-frame updates, and talks to the rest of the game through the typed `EventBus` (`src/core/types.ts` lists every event).

| To add... | Start from |
|---|---|
| A new mechanic or feature system | Implement `RuntimeSystem`, register it in `Game.ts`, emit or subscribe to events |
| A bouncy surface | Set `userData.bouncePad = { strength, radius }` on any mesh; `BouncePadSystem` finds it |
| Enemies or critters | `src/creatures/` (procedural rigs, pure brain functions, navcat crowd in `CreatureSystem`) |
| Portals | `src/portals/` (`portalMath.ts` for transforms, `PortalView.ts` for the off-axis camera) |
| Feedback and feel | `src/juice/` (particles, hitstop, FOV punch, squash and stretch) and `FeedbackPlayer` |
| Sounds or music | `src/audio/SFXEngine.ts` and the data-only score in `src/audio/musicScore.ts` |
| A showcase station | `src/level/ShowcaseLayout.ts` and `src/level/ProceduralBuilder.ts` |

## Level Editor

The editor works on your own levels. Open it from the main menu with `Create Level`, or with `Edit` on a saved level under `Levels`. The built-in levels are made in code and are not editable; pressing `F1` there says so.

A new level opens on a starter scene, the way a game engine opens on a sample scene: a small garden course that already plays from the start gate to the goal and uses a piece from every tab. Move, copy, or delete what is there, or start from bare ground with `Ctrl+O`, then `Empty ground`.

The palette at the bottom has a tab per kind of piece:

| Tab | Pieces |
|---|---|
| Build | Block, floor, pillar, stairs, ramp, door frame, spawn, trigger |
| Play | Coin, checkpoint flag, goal beacon, bounce pad, spikes |
| Nature | Tree, pine, bush, flowers, grass, rock, bouncy mushroom |
| Props | Pushable crate, hedge wall, gate, hot-air balloon |
| Creatures | Chomper (an enemy that patrols, chases, and bites) and critter (friendly, bounce on it) |

| Step | How |
|---|---|
| Place a piece | Pick a tab, then a piece (or keys `1` to `9` for the open tab), and click. It lands on whatever is under the cursor, so clicking the top of a block stacks on it. `Shift`+click keeps the piece in hand, `R` turns it a quarter. |
| Add gameplay | The **Play** tab has coins, checkpoint flags, a goal beacon, bounce pads, and spikes; **Creatures** has enemies and critters. The Spawn piece is where the hero starts. A level with a goal gets an objective and a results card. |
| Edit | Click a piece, then `W` move, `E` rotate, `R` scale, or type values in the inspector. `Ctrl+D` duplicates, `Delete` removes, `Ctrl+Z` / `Ctrl+Y` undo and redo. On a Mac use `Cmd`. |
| Look around | Hold the right mouse button to look, and add `W A S D` to fly. Scroll moves in and out, `F` focuses the selection. |
| Play | `F1` or the Play button starts the game on the level as it stands; `F1` again returns to the editor with your work and undo history intact. |
| Keep it | `Ctrl+S` saves to this browser (it then appears under `Levels`), `Ctrl+O` opens a saved level or a `.json` file, or starts a new one, and Export downloads the level as a file you can share or commit. |

Press `?` in the editor for the full list of controls.

Good to know:

- Editor pieces and the running game share one set of objects and colliders (`src/level/customLevelObjects.ts`), so what you stand on while playing is what you placed.
- Coins, flags, the goal, spikes and creatures are markers: they are saved as plain objects in the level file, and the matching game system puts the real thing on each one when play starts. Add your own in `src/editor/brushes/` (`gameplayBrushes.ts`, `sceneryBrushes.ts`): a piece declares its model, its collider shape (box, cylinder, its own triangles, or none), and whether it starts static or dynamic.
- Creatures walk on a navmesh built from the level's solid pieces each time play starts, so they path around hedges, trees and blocks you place. A creature needs ground under it; one placed in mid-air is skipped.
- Trees, rocks and gates are solid; bushes, flowers, grass and balloons are decoration to walk through. A Grass piece is a 6 m patch of lawn with soft edges; lay several side by side for a meadow. Moving platforms, doors, ropes, ladders and vehicles are not editor pieces yet.
- Trigger pieces are saved with the level for your own code to read; nothing in the demo reacts to them.
- Undo covers placing, deleting, duplicating, moving, renaming, and inspector edits. Hiding, locking, and grouping in the scene list are not undoable, and hiding a piece only hides it while editing.
- An imported GLB lasts for the session. Copy the file to `public/assets/models/` so a saved level can find it again.

## Developer Workflow

### Useful scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the local Vite dev server |
| `npm run build` | Type-check and create the production build in `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run test` | Run Vitest unit tests in `src/**/*.test.ts` |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run lint` | Run Biome checks on `src/` |
| `npm run lint:fix` | Apply Biome fixes on `src/` |
| `npm run assets:models` | Rebuild the character GLB from the source animation packs |
| `npx playwright test` | Run Playwright browser coverage from `tests/` |
| `node scripts/perf-matrix.mjs` | Measure frame rates under emulated device classes (needs `npm run dev` running) |
| `node scripts/readme-screenshots.mjs` | Retake the README screenshots from the running game (needs `npm run dev` running) |
| `node trailer/capture/shots.mjs` | Record the trailer's shots from the running game; see [trailer/README.md](trailer/README.md) for the whole pipeline |

Install the Playwright browser once with:

```bash
npx playwright install chromium
```

### Useful local URLs

Append these to your local dev URL when you want a faster repro:

| Path | Use it for |
|---|---|
| `/` | Normal startup through the main menu |
| `/?station=navigation` | Jump straight into one station (here, the Creature Garden) |
| `/?station=portals` | Warp Rings |
| `/?station=adventure` | Sky Garden Run |
| `/?spawn=overviewMid` | Load the full showcase from a review spawn |
| `/?forceWebGL=1` | Force the compatibility renderer |
| `/?experimentalRenderer=1` | Opt Safari into the experimental renderer for debugging |

Station keys: `steps`, `slopes`, `movement`, `doubleJump`, `grab`, `throw`, `door`, `vehicles`, `platformsMoving`, `platformsPhysics`, `materials`, `vfx`, `navigation`, `portals`.

### Dev-only debug surface

In dev builds, `window.__KINEMA__` exposes helpers used by tests and debugging flows, including player state, teleports, vehicle inspection, creature and portal state, graphics profile toggles, and input simulation helpers.

## Architecture

```mermaid
flowchart TD
  A["src/main.ts"] --> B["Bootstrap renderer, physics, input, audio, and menus"]
  B --> C["src/Game.ts"]
  C --> D["Runtime systems"]
  C --> E["LevelManager"]
  C --> F["UI and menu flow"]
  D --> D1["Creatures, portals, bounce pads"]
  D --> D2["Health, checkpoints, collectibles, hazards"]
  D --> D3["Particles, audio, debug"]
  E --> G["Procedural showcase"]
  E --> H["Single-station loads"]
  E --> I["Saved and editor levels"]
  F --> J["Main menu, level select, settings, help"]
  F --> K["Lazy-loaded editor"]
```

### Repo map

| Path | Responsibility |
|---|---|
| `src/core/` | Shared types, constants, event bus, settings, and the fixed-step game loop |
| `src/physics/` | Rapier world setup and physics helpers |
| `src/character/` | Player controller, motor, FSM states, and animation |
| `src/camera/` | Orbit follow camera with spring arm and collision |
| `src/creatures/` | Creature rigs, behaviour logic, and the navmesh crowd system |
| `src/portals/` | Portal math, off-axis portal cameras, and the warp ring system |
| `src/navigation/` | Navmesh generation and the debug overlay |
| `src/interaction/` | Focus detection and interactables such as doors, ropes, beacons, and throwables |
| `src/vehicle/` | Car and drone controllers plus vehicle orchestration |
| `src/level/` | Showcase layout, procedural builder, level loading, lighting, and asset loading |
| `src/juice/` | Particles, hitstop, FOV punch, screen shake, squash and stretch, drop shadow |
| `src/audio/` | Procedural SFX, the adaptive music engine, and its score |
| `src/renderer/` | Renderer bootstrapping, graphics profiles, dynamic resolution, post-processing |
| `src/editor/` | In-browser level editor, brushes, tools, panels, and serialization |
| `src/ui/` | HUD, loading screen, menus, and debug panel |
| `src/systems/` | Runtime feature systems registered by `src/Game.ts` |
| `public/assets/` | Models, HDR environments, sprites, and other static assets |
| `tests/` | Playwright browser coverage and screenshot-oriented verification |

Path aliases such as `@core`, `@character`, `@creatures`, `@portals`, and `@renderer` are configured in `tsconfig.json` and `vite.config.ts` for every top-level domain under `src/`.

## Testing And Verification

Use this as the standard pre-merge pass:

```bash
npm run test
npm run lint
npm run build
npx playwright test
```

Notes:

- Playwright auto-starts the Vite dev server through `playwright.config.ts`.
- Unit tests live beside source files as `*.test.ts`.
- Browser coverage in `tests/` covers procedural loads, creatures, portals, graphics profiles, controls, mobile layouts, and rendering regressions.

## Essential Controls

| Input | Action |
|---|---|
| `W A S D` | Move |
| Mouse | Look |
| `Space` | Jump (press again in the air to double jump) |
| `Shift` | Sprint or vehicle boost |
| `F` | Interact, grab, or enter/exit vehicles |
| Left mouse | Throw what the hero is carrying; a crosshair appears while something is in hand |
| `C` / `Left Ctrl` | Crouch or handbrake |
| `Escape` | Pause menu |
| `` ` `` | Debug panel |
| `F1` | In your own levels: switch between editing and playing |

Use the in-app `Help` menu for the full control reference, including rope, vehicle, gamepad, and mobile touch mappings.

## Compatibility And Performance Notes

- Kinema is WebGPU-first, with a compatibility WebGL path for browsers that need it.
- Safari and Apple mobile browsers default to the compatibility renderer because that path is more reliable today.
- On first run the graphics profile is picked from device hints (mobile, CPU cores, memory). Players can change it in Settings.
- Dynamic resolution lowers the render scale when frames run long and raises it again when there is headroom. It can be turned off in Settings.
- Lawns draw fewer tufts on lighter profiles: all of them on cinematic, three quarters on balanced, 40% on performance.
- Live portal views need the WebGPU renderer on the balanced or cinematic profile; elsewhere the rings show an animated swirl.
- Imported GLBs are session-local unless you add them under `public/assets/models/`.
- The three.js WebGPU bundle is the largest download (about 470 KB gzipped); it loads once and is cached as its own chunk.

### Measured frame rates

`node scripts/perf-matrix.mjs` (with `npm run dev` running) loads Sky Garden Run under four emulated device classes and prints this table. Measured on a desktop GPU in headless Chromium, which caps at 60 fps:

| Device class | Auto profile | Load | Start view (avg / 1% low) | Garden view (avg / 1% low) |
| --- | --- | --- | --- | --- |
| Desktop 1080p (1920x1080@1x) | balanced | 5.9 s | 60 / 60 fps | 60 / 60 fps |
| Laptop 768p, CPU 4x slower (1366x768@1x) | balanced | 5.0 s | 49 / 30 fps | 56 / 30 fps |
| Phone landscape, CPU 4x slower (844x390@3x) | performance | 6.4 s | 60 / 60 fps | 59 / 30 fps |
| Budget phone, CPU 6x slower (740x360@2x) | performance | 7.5 s | 35 / 20 fps | 32 / 15 fps |

Only the CPU is slowed down; the GPU is not. The phone rows show that the auto quality tier picks the performance profile and how the game's CPU work scales, not what a phone's GPU delivers. The budget row is CPU-bound at 32 to 35 fps. Test on real phones before you ship.
- The editor is desktop-first; mobile support is focused on gameplay and validation rather than full editing workflows.

## Deploying

`npm run build` produces a static site in `dist/` that any static host can serve. Vercel Web Analytics is included only when the build runs on Vercel (the build sets `VERCEL=1`); other builds ship without it.

## Credits

- Universal Animation Library and Universal Animation Library 2 animation packs by Quaternius (CC0 1.0)
- HDR environments from Poly Haven (CC0)
- Cloud lightning model by Kyyy_24 (CC BY 4.0)
- Smoke particle textures by Kenney (CC0)
- Fredoka and Nunito typefaces (SIL Open Font License 1.1), packaged by Fontsource
- Fire effect inspired by the Shadertoy "Night Campfire" by Maurogik

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Pranshul Chandhok.
