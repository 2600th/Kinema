/**
 * Cut the captured shots into the trailer's clips, one per slot on the music's bar grid.
 *
 * Each clip is assembled from a shot's own frames (trailer/footage/.frames-<shot>), so a cut
 * is exact to the frame and a clip that has to fit a slot is re-timed by picking frames, not
 * by stretching video. Run after shots.mjs:
 *
 *   node trailer/capture/cut.mjs
 */
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";

const FPS = 30;
const OUT = "trailer/film/assets/footage";
const pad = (n) => String(n).padStart(5, "0");

/** name -> segments of [shot, first frame, last frame, frames in the clip (default: as shot)]. */
const CLIPS = {
  "01-skydive": [["open", 31, 159]],
  "02-run": [["open", 160, 328, 128]],
  "03-rope": [["rope", 142, 270]],
  "04-bounce": [["bounce", 0, 127]],
  "05-stomp": [["chase", 60, 188]],
  "07-drone": [["drone", 60, 188]],
  "08-buggy": [["buggy", 12, 140]],
  "08b-throw": [["throw", 6, 133]],
  "09-build": [["build", 20, 323, 257]],
  "10-play": [["build", 326, 454]],
  "11-clear": [["build", 520, 647]],
  // One beat each: hop, swing, drive, stomp.
  "12-recap": [
    ["open", 262, 277],
    ["rope", 232, 247],
    ["buggy", 84, 99],
    ["chase", 92, 107],
  ],
};

mkdirSync(OUT, { recursive: true });
for (const [name, segments] of Object.entries(CLIPS)) {
  const dir = `trailer/footage/.cut-${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let count = 0;
  for (const [shot, first, last, length = last - first + 1] of segments) {
    for (let i = 0; i < length; i++) {
      const source = first + Math.round((i * (last - first)) / Math.max(1, length - 1));
      copyFileSync(`trailer/footage/.frames-${shot}/${pad(source)}.jpg`, `${dir}/${pad(count++)}.jpg`);
    }
  }
  const encode = spawnSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${dir}/%05d.jpg`]
      .concat(["-c:v", "libx264", "-crf", "15", "-preset", "medium", "-pix_fmt", "yuv420p"])
      .concat(["-g", "8", "-movflags", "+faststart", `${OUT}/${name}.mp4`]),
    { stdio: "inherit" },
  );
  if (encode.status !== 0) throw new Error(`ffmpeg failed for ${name}`);
  rmSync(dir, { recursive: true, force: true });
  console.log(`${name}: ${count} frames, ${(count / FPS).toFixed(3)} s`);
}
