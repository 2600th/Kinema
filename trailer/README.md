# Trailer

A 65-second trailer made from the game itself: every shot is the real game steered frame by
frame, the music is the game's own score rendered offline, and the edit is a
[HyperFrames](https://hyperframes.heygen.com) project (HTML and GSAP rendered to video).

| Folder | What is in it |
| --- | --- |
| `capture/` | Scripts that record the shots, render the score and cut the clips |
| `film/` | The edit: `index.html`, the overlay scenes in `compositions/`, `SPEC.md` (shot list on the bar grid), `STORYLINES.md`, `REVIEW.md` |
| `footage/` | Captured frames and shots (git-ignored, about 1 GB) |

## Rebuild it

Needs Node 22+, FFmpeg on the path and a GPU the browser can use.

```bash
npm run dev                          # the game, in another terminal (http://localhost:5173)
node trailer/capture/shots.mjs       # record every shot (about three minutes)
node trailer/capture/music.mjs       # render and level the score
node trailer/capture/cut.mjs         # cut the shots to the bar grid
cd trailer/film
npx hyperframes check                # lint, layout, contrast
npx hyperframes preview              # scrub and edit in the Studio
npx hyperframes render --quality delivery --output ../kinema-trailer.mp4
cd ../..
node trailer/capture/readme.mjs      # the main README's preview loop and 720p copy (docs/readme/)
```

`shots.mjs` takes shot names (`open`, `rope`, `bounce`, `chase`, `buggy`, `drone`, `throw`, `build`)
to record just those. Creatures decide for themselves, so the `chase` shot rolls takes until one
has a clean stomp and a hero who never stalls, and where the stomp falls differs between runs:
the script prints the stomp frames, so set `05-stomp` in `cut.mjs` to start 36 frames before the
first one (and the recap's stomp beat 4 frames before it) before cutting.

## How the footage is captured

`capture/rig.mjs` takes over the page's clock, so the game only advances when the script steps
it: one thirtieth of a second, one screenshot, repeat. Every frame is rendered in full however
long it takes, which gives footage with no dropped frames and lets a shot steer the hero and the
camera on exact frames (the skydive lands on the bar because the script knows which frame that
is). Slow motion is a smaller step. The vehicle shots render a larger frame and crop it, which is
a real telephoto rather than a digital zoom.

## Sound

The music is "Toybox Stroll" from `src/audio/musicScore.ts`, written for this project. The
whooshes, the bass hit and the click are from the sound library bundled with the HyperFrames CLI
(`film/.media/`).
