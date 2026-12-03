<div align="center">

# Kinema

**A third-person platformer that runs in the browser. Play it, then reuse the parts.**

TypeScript · Three.js (WebGPU) · Rapier · navcat · Tone.js · Vite

[**Play the live demo**](https://kinema-play.vercel.app) · [Watch the trailer](https://kinema-play.vercel.app/trailer.mp4) · [Quick start](#-quick-start) · [Build on it](#-build-on-kinema)

<a href="https://kinema-play.vercel.app/trailer.mp4"><img src="docs/readme/trailer-preview.webp" alt="Kinema in motion: a skydive into the level, a rope swing, a bounce pad launch, a stomp, a buggy drive, and the level editor" width="720"></a>

<sub>A 12-second silent loop. Click it for the full 65-second trailer with sound.</sub>

</div>

## TL;DR

- **What:** a small, complete 3D platformer and the framework under it. MIT licensed.
- **In the box:** a tuned character controller, creatures, portals, vehicles, a level editor, game feel, and adaptive music.
- **Runs on:** desktop, laptop, and phone. WebGPU first, WebGL fallback. Keyboard, gamepad, and touch.
- **Start:** `npm ci`, then `npm run dev`, then click **Play**.

## ⚡ Quick start

**You need:** Node.js 20.19+ or 22.12+, npm 10+, and Chrome or Edge. Safari works too, on the compatibility renderer.

```bash
npm ci
npm run dev
```

Open <http://localhost:5173>, then:

1. Click **Play**. Click the canvas once to lock the mouse and turn the sound on.
2. Move with `W A S D`, jump with `Space`, interact with `F`.
3. Press `Escape` for the pause menu, or `` ` `` for the debug panel.

## 🧭 Pick your path

| I want to... | Go to |
|---|---|
| Just play it | [Try these six things](#-try-these-six-things) |
| See what it looks like | [Screenshots](#-screenshots) |
| Reuse the code in my own game | [Build on Kinema](#-build-on-kinema) |
| Make a level without writing code | [Level editor](#-level-editor) |
| Understand how it is put together | [Architecture](#-architecture) |
| Check it runs on my device | [Devices and performance](#-devices-and-performance) |
| Run the tests | [Scripts and tests](#-scripts-and-tests) |

## 👀 Try these six things

About five minutes, start to finish.

1. **Play Level.** Sky Garden Run: a three-act course with five checkpoint flags, three hidden big coins, and medals at the end.
2. **Sandbox, then Whole Sandbox.** Walk the showcase corridor: 14 feature stations in a row. Run at the birds on the way, and see who pops out of the boxes.
3. **Sandbox, then any station card.** Loads one station on its own.
4. **Creature Garden.** Stomp a chomper. Press `T` to send a critter somewhere and `N` to see the navmesh.
5. **Warp Rings.** Walk through a ring, drop into the floor ring, or stand in front of the cannon.
6. **Create Level.** Place blocks, coins, and a goal. `F1` plays it. `F1` again goes back to building.

## 📸 Screenshots

Every image is the running game, captured at 1600x900 on the WebGPU renderer.

![Sky Garden Run: the hero at the first checkpoint, the creature garden beyond](docs/readme/sky-garden-landing.webp)

| Sky Garden Run | The creature garden |
|---|---|
| ![The start of Sky Garden Run: the gate, the stepping stones, and a monkey hanging in the tree](docs/readme/sky-garden-run.webp) | ![Chompers closing in on the hero in the meadow](docs/readme/sky-garden-meadow.webp) |
| A designed three-act level, from stepping stones up to a summit beacon. | Chompers patrol and chase through meadows that part around the hero's feet. |

| The world notices you | Toy effects |
|---|---|
| ![A jack-in-the-box has popped open and cranes its neck toward the hero](docs/readme/ambient-life.webp) | ![The effects station: a campfire, a confetti popper, and a rain cloud riding a rainbow](docs/readme/station-effects.webp) |
| Jack-in-the-boxes pop up to watch you pass, birds scatter, and monkeys lob coconuts. | Bubbles, a campfire, confetti, a rain cloud, and a star hoop, built from the level's own toy parts. |

| Warp Rings | Level editor |
|---|---|
| ![Warp Rings station](docs/readme/station-warp-rings.webp) | ![The level editor on its starter scene](docs/readme/level-editor.webp) |
| Paired rings show a live view of the other side. Your momentum carries through. | A new level opens on a playable starter scene. |

| Creature Garden station | Vehicles |
|---|---|
| ![Creature Garden station](docs/readme/station-creature-garden.webp) | ![Driving the wind-up buggy](docs/readme/station-vehicles.webp) |
| Critters wander and flee on a navmesh. Stomp a chomper to flatten it, or bounce off the mushroom caps. | A wind-up buggy and a hover drone, both driveable and both modelled in code. |

| Materials | Main menu |
|---|---|
| ![The materials station: ten toy finishes on turntables, from a gummy cube to a magma core](docs/readme/station-materials.webp) | ![Kinema main menu](docs/readme/main-menu.webp) |
| Ten toy finishes on turntables, from a gummy cube to a magma core. | Play the level, open the sandbox, or build your own. |

![The showcase corridor from above: fourteen feature stations in a row](docs/readme/showcase-overview.webp)

## ✨ What you get

- **Movement that feels good.** Coyote time, jump buffering, apex hang, double jump, crouch, ladders, ropes, grab, carry, and throw.
- **Game feel built in.** Hitstop, FOV punch, camera shake, squash and stretch, particles, and a drop shadow.
- **Living worlds.** Creatures that path-find on a navmesh, chase you, and can be stomped flat.
- **Ambient life.** Jack-in-the-boxes crane their necks to watch you, birds scatter underfoot, monkeys lob coconuts from the trees, and one toy changes whenever you look away. All posed with IK in code.
- **Portals.** Warp rings with a live view of the other side. Momentum carries through.
- **Vehicles and toys.** A buggy, a hover drone, bounce pads, boost pads, and moving platforms.
- **A level editor.** Click to place pieces, press `F1` to play what you built.
- **Sound made in code.** Procedural sound effects and a music score that follows the action.
- **Any device.** Auto graphics profile, dynamic resolution, WebGL fallback, touch and gamepad.
- **No freeze on entry.** A level's shaders compile behind the loading screen.
- **Tested.** Unit tests, browser tests, linting, and a production build.

<details>
<summary><b>The full feature list,</b> area by area</summary>

<br>

| Area | Highlights |
|---|---|
| Character | Dynamic floating-capsule controller with coyote time, jump buffering, apex hang, double jump, crouch, ladders, ropes, and grab/carry/throw |
| Hero | An original wind-up toy robot built in code on the animation rig: a face screen that blinks and reacts, idle fidgets, a victory dance |
| Creatures and AI | navcat navmesh crowds; critters wander and flee, chompers patrol, chase, and can be stomped flat |
| Ambient life | Jack-in-the-boxes on FABRIK necks, bird flocks that scatter and resettle, tree monkeys on two-bone IK arms throwing physics coconuts, and a toy that changes when it is out of view |
| Portals | Warp ring pairs with off-axis live portal views, momentum-preserving transfer, a floor and ceiling loop, and a ball cannon |
| Toys | Data-driven bounce pads (`userData.bouncePad`), springy mushrooms, a trampoline, boost pads, and moving platforms |
| Vehicles | Driveable wind-up buggy and ring-guarded hover drone, both modelled in code (`vehicleModels.ts`) |
| World | Sky Garden Run (a designed three-act level), a showcase corridor with 14 feature stations, and a garden kit of island undersides, swaying trees and flowers, gates and balloons, lawns that roll with the wind and part around the hero, and sign plaques that stay sharp from across a station |
| Game flow | Checkpoint flags, objectives, hearts that refill at the last flag, coin magnet, and a level-clear results card |
| Juice | Particle pools, hitstop, FOV punch, camera trauma, spring-driven squash and stretch, shared easing curves, and a blob drop shadow |
| Audio | Procedural Tone.js SFX and a layered music score that follows gameplay intensity |
| Rendering | WebGPU-first with WebGL fallback, three graphics profiles, dynamic resolution, GTAO, SSR, bloom, SMAA/FXAA, LUT grading, HDR environments, and shader precompilation behind the loading screen |
| Editor | Click-to-place build and gameplay pieces, GLB import, transform gizmo, scene list, inspector, undo/redo, save, open, export, and instant play |
| Input | Keyboard and mouse, gamepad, and mobile touch controls |
| Tooling | Vitest unit tests, Playwright browser tests, Biome linting, and a device-class frame-rate script |

</details>

## 🎮 Controls

| Input | Action |
|---|---|
| `W A S D` | Move |
| Mouse | Look |
| `Space` | Jump. Press again in the air to double jump. |
| `Shift` | Sprint, or vehicle boost |
| `F` | Interact, grab, or enter and exit vehicles |
| Left mouse | Throw what the hero is carrying. A crosshair shows while something is in hand. |
| `C` / `Left Ctrl` | Crouch, or handbrake |
| `Escape` | Pause menu |
| `` ` `` | Debug panel |
| `F1` | In your own levels: switch between editing and playing |

Rope, vehicle, gamepad, and touch mappings are in the in-app **Help** menu.

## 🧱 Build on Kinema

**The one idea to know:** gameplay lives in runtime systems.

- A system is a class that implements `RuntimeSystem` (`src/core/RuntimeSystem.ts`).
- It is registered in `src/Game.ts`.
- It gets level setup and teardown hooks, plus fixed-step and per-frame updates.
- It talks to everything else through the typed `EventBus`. `src/core/types.ts` lists every event.

| To add... | Start from |
|---|---|
| A new mechanic or feature system | Implement `RuntimeSystem`, register it in `Game.ts`, emit or subscribe to events |
| A bouncy surface | Set `userData.bouncePad = { strength, radius }` on any mesh; `BouncePadSystem` finds it |
| Enemies or critters | `src/creatures/` (procedural rigs, pure brain functions, navcat crowd in `CreatureSystem`) |
| Ambient creatures | `src/creatures/ambient/` (FABRIK and two-bone IK in `ik.ts`, one file per creature, spots in `ambientLayout.ts`) |
| Portals | `src/portals/` (`portalMath.ts` for transforms, `PortalView.ts` for the off-axis camera) |
| Feedback and feel | `src/juice/` (particles, hitstop, FOV punch, squash and stretch) and `FeedbackPlayer` |
| Sounds or music | `src/audio/SFXEngine.ts` and the data-only score in `src/audio/musicScore.ts` |
| A showcase station | `src/level/ShowcaseLayout.ts` and `src/level/ProceduralBuilder.ts` |

## 🔨 Level editor

**Open it:** main menu, then `Create Level`. Once you have saved a level, the same button asks whether to start a new one or carry on with one of yours (`Edit`, `Play`, or `Delete`).

**The loop:**

1. **Pick** a tab and a piece in the palette at the bottom.
2. **Click** to place it. It lands on whatever is under the cursor.
3. **Adjust** with `W` move, `E` rotate, `R` scale.
4. **Play** with `F1`. Press `F1` again to return, with your undo history intact.
5. **Save** with `Ctrl+S`. The level then appears under `Levels`.

Press `?` in the editor for every control. On a Mac, use `Cmd` for `Ctrl`.

A new level opens on a starter scene: a small garden course that already plays from the start gate to the goal. For bare ground, press `Ctrl+O`, then `Empty ground`.

The built-in levels are made in code and are not editable. Pressing `F1` there says so.

<details>
<summary><b>Palette:</b> every piece, tab by tab</summary>

<br>

| Tab | Pieces |
|---|---|
| Build | Block, floor, pillar, stairs, ramp, door frame, spawn, trigger |
| Play | Coin, checkpoint flag, goal beacon, bounce pad, spikes |
| Nature | Tree, pine, bush, flowers, grass, rock, bouncy mushroom |
| Props | Pushable crate, hedge wall, gate, hot-air balloon |
| Creatures | Chomper (an enemy that patrols, chases, and bites) and critter (friendly, bounce on it) |

</details>

<details>
<summary><b>Every editor action,</b> step by step</summary>

<br>

| Step | How |
|---|---|
| Place a piece | Pick a tab, then a piece (or keys `1` to `9` for the open tab), and click. It lands on whatever is under the cursor, so clicking the top of a block stacks on it. `Shift`+click keeps the piece in hand, `R` turns it a quarter. |
| Add gameplay | The **Play** tab has coins, checkpoint flags, a goal beacon, bounce pads, and spikes; **Creatures** has enemies and critters. The Spawn piece is where the hero starts. A level with a goal gets an objective and a results card. |
| Edit | Click a piece, then `W` move, `E` rotate, `R` scale, or type values in the inspector. `Ctrl+D` duplicates, `Delete` removes, `Ctrl+Z` / `Ctrl+Y` undo and redo. |
| Look around | Hold the right mouse button to look, and add `W A S D` to fly. Scroll moves in and out, `F` focuses the selection. |
| Play | `F1` or the Play button starts the game on the level as it stands; `F1` again returns to the editor with your work and undo history intact. |
| Keep it | `Ctrl+S` saves to this browser, `Ctrl+O` opens a saved level or a `.json` file, or starts a new one, and Export downloads the level as a file you can share or commit. |

</details>

<details>
<summary><b>Good to know</b> before you build something big</summary>

<br>

- **One set of objects.** Editor pieces and the running game share objects and colliders (`src/level/customLevelObjects.ts`). What you stand on while playing is what you placed.
- **Markers.** Coins, flags, the goal, spikes, and creatures are saved as plain objects in the level file. The matching game system puts the real thing on each one when play starts.
- **Your own pieces.** Add them in `src/editor/brushes/` (`gameplayBrushes.ts`, `sceneryBrushes.ts`). A piece declares its model, its collider shape (box, cylinder, its own triangles, or none), and whether it starts static or dynamic.
- **Creatures need ground.** They walk on a navmesh built from the level's solid pieces each time play starts, so they path around what you place. One placed in mid-air is skipped.
- **Solid or not.** Trees, rocks, and gates are solid. Bushes, flowers, grass, and balloons are decoration to walk through.
- **Grass.** A Grass piece is a 6 m patch of lawn with soft edges. Lay several side by side for a meadow.
- **Not editor pieces yet.** Moving platforms, doors, ropes, ladders, and vehicles.
- **Triggers.** Saved with the level for your own code to read. Nothing in the demo reacts to them.
- **Undo.** Covers placing, deleting, duplicating, moving, renaming, and inspector edits. Hiding, locking, and grouping in the scene list are not undoable, and hiding a piece only hides it while editing.
- **Imported GLBs.** They last for the session. Copy the file to `public/assets/models/` so a saved level can find it again.
- **Desktop first.** On phones the focus is playing, not editing.

</details>

## 🧪 Scripts and tests

**The pre-merge pass:**

```bash
npm run test
npm run lint
npm run build
npx playwright test
```

Install the Playwright browser once with `npx playwright install chromium`. Playwright starts the dev server by itself.

<details>
<summary><b>All scripts</b></summary>

<br>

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

Unit tests live beside source files as `*.test.ts`. Browser tests in `tests/` cover procedural loads, creatures, portals, graphics profiles, controls, mobile layouts, and rendering regressions.

</details>

<details>
<summary><b>Shortcut URLs</b> for a faster repro</summary>

<br>

Append these to your local dev URL:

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

</details>

<details>
<summary><b>Debug surface</b> (dev builds only)</summary>

<br>

In dev builds, `window.__KINEMA__` exposes helpers used by tests and debugging: player state, teleports, vehicle inspection, creature and portal state, graphics profile toggles, and input simulation.

</details>

## 🧩 Architecture

**In one line:** `main.ts` boots the engine parts, `Game.ts` wires them, and runtime systems hold the gameplay.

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
  F --> J["Main menu, sandbox, create level, settings, help"]
  F --> K["Lazy-loaded editor"]
```

<details>
<summary><b>Repo map:</b> what each folder is for</summary>

<br>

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
| `public/assets/` | The character model, HDR environments, and colour-grading LUTs |
| `tests/` | Playwright browser coverage and screenshot-oriented verification |

Path aliases such as `@core`, `@character`, `@creatures`, `@portals`, and `@renderer` are configured in `tsconfig.json` and `vite.config.ts` for every top-level domain under `src/`.

</details>

## 📱 Devices and performance

- **WebGPU first.** Browsers that need it get a compatibility WebGL path.
- **Safari and Apple mobile browsers** use the compatibility renderer by default. It is the more reliable path there today.
- **Graphics profile** is picked on first run from device hints (mobile, CPU cores, memory). Players can change it in Settings.
- **Dynamic resolution** lowers the render scale when frames run long and raises it when there is headroom. It can be turned off in Settings.
- **Shaders compile behind the loading screen,** so a level does not freeze when it first appears.
- **Live portal views** need the WebGPU renderer on the balanced or cinematic profile. Elsewhere the rings show an animated swirl.
- **Lawns** draw fewer tufts on lighter profiles: all on cinematic, three quarters on balanced, 40% on performance.
- **Download size.** The three.js WebGPU bundle is the largest file, about 470 KB gzipped. It loads once and is cached as its own chunk.

<details>
<summary><b>Measured frame rates</b> across four device classes</summary>

<br>

`node scripts/perf-matrix.mjs` (with `npm run dev` running) loads Sky Garden Run under four emulated device classes and prints this table. Measured on a desktop GPU in headless Chromium, which caps at 60 fps.

**WebGPU renderer:**

| Device class | Auto profile | Load | Start view (avg / 1% low) | Garden view (avg / 1% low) |
| --- | --- | --- | --- | --- |
| Desktop 1080p (1920x1080@1x) | balanced | 3.6 s | 60 / 60 fps | 60 / 60 fps |
| Laptop 768p, CPU 4x slower (1366x768@1x) | balanced | 7.2 s | 54 / 30 fps | 59 / 30 fps |
| Phone landscape, CPU 4x slower (844x390@3x) | performance | 7.5 s | 60 / 60 fps | 60 / 60 fps |
| Budget phone, CPU 6x slower (740x360@2x) | performance | 10.1 s | 39 / 15 fps | 35 / 20 fps |

**WebGL2 fallback** (`node scripts/perf-matrix.mjs --webgl`):

| Device class | Auto profile | Load | Start view (avg / 1% low) | Garden view (avg / 1% low) |
| --- | --- | --- | --- | --- |
| Desktop 1080p (1920x1080@1x) | balanced | 6.3 s | 60 / 60 fps | 60 / 60 fps |
| Laptop 768p, CPU 4x slower (1366x768@1x) | balanced | 7.4 s | 48 / 30 fps | 50 / 30 fps |
| Phone landscape, CPU 4x slower (844x390@3x) | performance | 7.0 s | 59 / 30 fps | 58 / 30 fps |
| Budget phone, CPU 6x slower (740x360@2x) | performance | 8.8 s | 34 / 20 fps | 37 / 12 fps |

How to read it:

- **Load** runs from opening the page to the hero standing in the level. It includes compiling the level's shaders.
- **Only the CPU is slowed down.** The GPU is not.
- **The phone rows** show that the auto quality tier picks the performance profile and how the game's CPU work scales. They do not show what a phone's GPU delivers.
- **The budget row** is CPU-bound at about 35 fps.
- **Test on real phones before you ship.**

</details>

## 🚀 Deploy

`npm run build` produces a static site in `dist/`. Any static host can serve it.

Two things are included only when the build runs on Vercel (the build sets `VERCEL=1`): Vercel Web Analytics, and the trailer file this README links to. Other builds ship without them.

## 🙏 Credits

- Universal Animation Library and Universal Animation Library 2 animation packs by Quaternius (CC0 1.0)
- HDR environments from Poly Haven (CC0)
- Fredoka and Nunito typefaces (SIL Open Font License 1.1), packaged by Fontsource

## 📄 License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Pranshul Chandhok.
