# Spec: Kinema trailer

GOAL:    The viewer wants to open the repo and play: "that runs in a browser, and I can build levels in it".
OUTPUT:  HyperFrames, 1920 x 1080, 30 fps.
TIME:    65.3 s x 30 = 1959 frames. Music 112 BPM in 4/4: 16.07 frames a beat, 64.29 a bar.
         Bar n starts at frame round((n - 1) x 64.2857). 30 bars of picture, then a one-second tail.
LOOK:    The game's own UI (src/ui/theme.css). Ink #1c2748, surface #ffffff, coral #ff5a5f / #d93b48,
         aqua #2ed3e6, sunny #ffc531, sky #2c7fe6 -> #5fb2ff -> #cfeaff.
         Display: Fredoka 700. Verbs 168 px (15.5% of frame height), white fill, 14 px ink stroke,
         10 px ink ledge under them, tilted -4 deg. Logo 300 px, white fill, 20 px coral stroke,
         28 px coral ledge. Body: Nunito 800-900, 34-54 px, ink on white plaques (radius 30 px,
         8 px ledge shadow at 10% ink). Medium: gameplay footage full-frame; type sits on it like the
         game's HUD. No grain, no vignette, no blur on footage.
OBJECTS: The hero (toy robot), islands, rope, trampoline, chomper, drone, buggy, crate and can
         pyramid, the editor's panels
         and cursor, the "Course clear!" card. All real footage or real UI; nothing redrawn.
MOTION:  Words pop: scale 0.4 -> 1 and -10 -> -4 deg in 10 frames, back.out(2) (playful spring).
         Plaques slide 60 px in 9 frames, power3.out. Exits 4 frames, power2.in. A landed word is still.
         Wipes: a 150%-wide panel skewed -10 deg crosses in 21 frames; covers on the bar line.
         A shot that arrives by hard cut settles from scale 1.06 in 12 frames, power3.out.
SHOTS:   f0-129     skydive in slow motion, landing on bar 3. Reads: "Real gameplay, in a browser tab".
         f129-257   run through the gate, hop the stones. "RUN". Cut on the bar.
         f257-386   rope swing and launch. "SWING".
         f386-514   trampoline to the perch. "BOUNCE".
         f514-643   chomper stomped. "STOMP". Drums drop for the last half bar.
         f643-771   sunny wipe, KINEMA slams on the bar, tagline, three tech pills on beats. Bass hit.
         f771-900   wipe off to the drone over the corridor. "FLY", "14 sandbox stations".
         f900-1029  buggy: handbrake drift, then hard on the brakes; rubber on the floor. "DRIVE".
         f1029-1157 crate picked up and thrown through a pyramid of cans. "THROW".
         f1157-1414 aqua sweep to the editor: cursor places a tree, a critter, a coin. "BUILD".
                    Cursor clicks Play; a coral iris opens from the button on bar 23.
         f1414-1543 the hero runs the level just built. "PLAY IT".
         f1543-1671 beacon lit, its beam rises, confetti, the game's "Course clear!" card.
         f1671-1736 one beat each: hop, swing, drive, stomp, with the word.
         f1736-1959 sky wipe, logo lands, repo button, the command to run it. Held 3 s+.
BANNED:  Dark void grounds; glow, bloom, particles as decoration; glass cards; type drifting after it
         lands; fade-and-slide-up on everything; the logo docked in a corner; corner brackets and HUD
         readouts that are not the game's; invented UI; a feature list as three cards.
QA:      f100 (hook line readable over clouds), f129 (landing frame is the cut), f300 (verb clear of
         the hero), f640-650 (wipe covers before the title), f700 (logo, tagline, pills), f771-785
         (wipe reveals the drone), f1090 (the can pyramid clear of the callout when the crate lands), f1230 (editor
         panels not covered by type), f1411-1428 (iris from the Play button), f1650 (results card
         unobstructed), f1830 (end card: URL and command).
