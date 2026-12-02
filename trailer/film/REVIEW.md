# Review

## Creative calls

- Built storyline 1, "Play it. Toy with it. Build it." The other two (one unbroken editor take; a
  word-per-beat montage) are in `STORYLINES.md`.
- Every shot is the real game. Nothing on screen is drawn for the trailer except the type, the
  colour wipes, the two cards and the cursor arrow in the editor take (the page has no cursor of
  its own in a headless capture).
- Cut on the bars of the game's own score at 112 BPM; the skydive is slow motion timed so the
  landing is the first downbeat with drums.
- The callouts use the game's UI language (white plaques, coral ledge, Fredoka and Nunito, the
  menu's logo treatment) and each sits where its shot's action is not.
- Transitions: hard cut with a settle inside an act; a slanted colour panel between acts; an iris
  that grows from the Play button the cursor clicks.

## Measured

- `hyperframes check`: ok. Lint, runtime, layout, motion, contrast, craft and audio all pass.
- Rendered file: 1920x1080, 30 fps, 65.300 s, H.264 + AAC.
- Loudness of the rendered file: -16.4 LUFS integrated, peak -1.0 dBFS. Music is present from
  0 s to the fade at 63.2 s (mean level between -14.0 and -17.7 dB at eleven points; the only
  silence is the last half second).
- Frames decoded from the rendered file at 24 instants were looked at.
- Every gameplay shot was re-recorded after the jump was retuned and the sandbox props restyled,
  and each cut's frames were re-read from the new takes.

## Not checked

- Nobody has listened to it. Levels are measured, not heard: whether the whooshes and the bass hit
  sit well against the score is a judgement for ears.
- It has not been watched at full speed, only as stills and contact sheets, so the feel of the
  cuts against the beat is unverified.
- Not viewed on a phone; the phone-width sheet was read instead.

## Weakest shots

- The buggy (30.0-34.3 s): now a handbrake drift and a hard stop that leave rubber, but the
  corridor is still flat; a ramp jump would be a better four seconds.
- The throw (34.3-38.6 s): framed tighter now, below the stall's own sign, with the callout
  raised clear of the cans. The thrown block is still small in frame.
- The rope (8.6-12.9 s): the clip ends as the hero comes down into the garden, a few frames
  before the landing; the follow camera lets the hero drop out of frame for a moment there.
- The drone (25.7-30.0 s): a steady climb from behind. It shows the corridor, not the flying.
- The chomper stomp (17.1-21.4 s): the clip opens with the hero already in the air; the run-up
  is not in it. It does keep moving: one chomper stomped, then straight on to a second. The take is whichever one the creatures gave; `shots.mjs` only guarantees a stomp with
  no hit taken.
- Dropped: warp rings (the follow camera loses the hero in the floor-to-ceiling loop).

## Warnings kept

- `gsap_repeated_fromto_without_baseline` on `#shot-recap`: four punches on the beat on one
  wrapper, on purpose; only the first renders immediately.
- `timeline_track_too_dense` on `supers`: all callouts live in one scene so they can be read and
  retimed together.
- `container_overflow` (info) on two verbs: they are `nowrap` and anchored to a frame edge.
