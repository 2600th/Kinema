/**
 * Make the files the main README and the repository page show from the trailer (docs/readme/):
 *
 *   trailer-preview.webp   a silent 12-second loop, one beat from six clips
 *   kinema-trailer.mp4     the whole trailer at 720p, small enough to live in the repository
 *   social-preview.jpg     the title card at 1280x640, for the repository's social preview
 *                          (uploaded by hand: GitHub, Settings, Social preview)
 *
 * GitHub does not play a repository's video inside a README, so the loop is an animated image
 * that links to the video. Run after cut.mjs and the render:
 *
 *   node trailer/capture/readme.mjs
 */
import { spawnSync } from "node:child_process";

const CLIPS = "trailer/film/assets/footage";
const OUT = "docs/readme";
const PREVIEW_FPS = 15;
const PREVIEW_WIDTH = 720;
/** A moment where the title card has finished animating in. */
const TITLE_SECONDS = 25.2;

/** The loop's beats: [clip, first frame, last frame + 1], two seconds each. */
const BEATS = [
  ["01-skydive", 60, 120],
  ["03-rope", 12, 72],
  ["04-bounce", 0, 60],
  ["05-stomp", 24, 84],
  ["08-buggy", 48, 108],
  ["09-build", 30, 90],
];

function ffmpeg(args) {
  const run = spawnSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
  if (run.status !== 0) throw new Error(`ffmpeg failed: ${args.at(-1)}`);
}

const trims = BEATS.map(
  ([, first, end], i) =>
    `[${i}:v]trim=start_frame=${first}:end_frame=${end},setpts=PTS-STARTPTS,` +
    `fps=${PREVIEW_FPS},scale=${PREVIEW_WIDTH}:-2:flags=lanczos[v${i}]`,
);
const joined = `${BEATS.map((_, i) => `[v${i}]`).join("")}concat=n=${BEATS.length}:v=1:a=0[out]`;
ffmpeg(
  BEATS.flatMap(([clip]) => ["-i", `${CLIPS}/${clip}.mp4`])
    .concat(["-filter_complex", [...trims, joined].join(";"), "-map", "[out]"])
    .concat(["-c:v", "libwebp_anim", "-q:v", "62", "-compression_level", "6", "-loop", "0", "-an"])
    .concat([`${OUT}/trailer-preview.webp`]),
);

ffmpeg(
  ["-i", "trailer/kinema-trailer.mp4", "-vf", "scale=1280:720:flags=lanczos"]
    .concat(["-c:v", "libx264", "-preset", "slow", "-crf", "26.5", "-pix_fmt", "yuv420p"])
    .concat(["-c:a", "aac", "-b:a", "112k", "-movflags", "+faststart", `${OUT}/kinema-trailer.mp4`]),
);
ffmpeg(
  ["-ss", String(TITLE_SECONDS), "-i", "trailer/kinema-trailer.mp4", "-frames:v", "1"]
    .concat(["-vf", "crop=iw:iw/2,scale=1280:640:flags=lanczos", "-q:v", "3", `${OUT}/social-preview.jpg`]),
);
console.log(`Wrote trailer-preview.webp, kinema-trailer.mp4 and social-preview.jpg to ${OUT}/`);
