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
- Rendered file: 1920x1080, 30 fps, 61.000 s, H.264 + AAC.
- Loudness of the rendered file: -16.6 LUFS integrated, true peak -1.0 dBTP. Music is present from
  0 s to the fade at 58.9 s (mean level sampled at eight points). The title's bass hit sits about
  5 dB over the music; the whooshes about 1-2 dB over.
- Frames decoded from the rendered file at 26 instants, including each seam, were looked at.

## Not checked

- Nobody has listened to it. Levels are measured, not heard: whether the whooshes and the bass hit
  sit well against the score is a judgement for ears.
- It has not been watched at full speed, only as stills and contact sheets, so the feel of the
  cuts against the beat is unverified.
- Not viewed on a phone; the phone-width sheet was read instead.

## Weakest shots

- The buggy (30.0-34.3 s): the chase camera keeps the car small and the corridor is flat, so it
  reads as a car on a plain. A ramp jump or a drift round an obstacle would be a better four
  seconds.
- The drone (25.7-30.0 s): a steady climb from behind. It shows the corridor, not the flying.
- The chomper stomp flashes the hero pink twice (the game's own hit feedback on the bounce); it
  can read as the hero being hurt.
- Dropped: warp rings (the follow camera loses the hero in the floor-to-ceiling loop) and
  pick-up-and-throw.

## Warnings kept

- `gsap_repeated_fromto_without_baseline` on `#shot-recap`: four punches on the beat on one
  wrapper, on purpose; only the first renders immediately.
- `timeline_track_too_dense` on `supers`: all callouts live in one scene so they can be read and
  retimed together.
- `container_overflow` (info) on two verbs: they are `nowrap` and anchored to a frame edge.
