/**
 * Render the game's own score ("Toybox Stroll", src/audio/musicScore.ts) to a WAV for the
 * trailer. The real MusicEngine plays into an offline audio context, so the file is the game's
 * music note for note; the intensity lane below is the only thing the trailer adds. The result
 * is then brought up to delivery loudness.
 *
 *   npm run dev            (in another terminal)
 *   node trailer/capture/music.mjs
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

/** The trailer is 30 bars; the score fades under the end card from the middle of the last one. */
const BARS = 31;
const FADE_FROM_BAR = 30.5;
/** [bar (1-based), intensity]: pad and tune to open, drums from bar 3, a breath before each act. */
const INTENSITY = [
  [1, 0.36],
  [3, 1],
  [10.5, 0.3],
  [11, 1],
  [22.5, 0.3],
  [23, 1],
];

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on("console", (message) => console.log("page:", message.text().slice(0, 200)));
await page.goto("http://localhost:5173/", { waitUntil: "domcontentloaded" });

const { base64, bar } = await page.evaluate(
  async ({ BARS, INTENSITY }) => {
    const source = await (await fetch("/src/audio/MusicEngine.ts")).text();
    const toneUrl = source.match(/from\s+"([^"]*tone[^"]*)"/)[1];
    const Tone = await import(/* @vite-ignore */ toneUrl);
    const { MusicEngine } = await import("/src/audio/MusicEngine.ts");
    const { SCORE_BPM } = await import("/src/audio/musicScore.ts");
    const bar = (60 / SCORE_BPM) * 4;
    const duration = BARS * bar;

    const buffer = await Tone.Offline(
      async ({ transport }) => {
        const engine = new MusicEngine();
        engine.output.toDestination();
        await engine.reverb.ready;
        // Set the layer mix outright at each mark; the engine's own easing is tuned for play,
        // where intensity drifts, and is too slow for a cut.
        const set = (value) => {
          engine.intensity = value;
          engine.targetIntensity = value;
          engine.applyLevels(true);
        };
        set(INTENSITY[0][1]);
        engine.start(0.02);
        set(INTENSITY[0][1]);
        for (const [at, value] of INTENSITY.slice(1)) {
          transport.schedule(() => set(value), (at - 1) * bar);
        }
      },
      duration,
      2,
      48000,
    );

    // 16-bit PCM WAV.
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    const bytes = new DataView(new ArrayBuffer(44 + left.length * 4));
    const text = (offset, value) => [...value].forEach((char, i) => bytes.setUint8(offset + i, char.charCodeAt(0)));
    text(0, "RIFF");
    bytes.setUint32(4, 36 + left.length * 4, true);
    text(8, "WAVEfmt ");
    bytes.setUint32(16, 16, true);
    bytes.setUint16(20, 1, true);
    bytes.setUint16(22, 2, true);
    bytes.setUint32(24, 48000, true);
    bytes.setUint32(28, 48000 * 4, true);
    bytes.setUint16(32, 4, true);
    bytes.setUint16(34, 16, true);
    text(36, "data");
    bytes.setUint32(40, left.length * 4, true);
    for (let i = 0; i < left.length; i++) {
      bytes.setInt16(44 + i * 4, Math.max(-1, Math.min(1, left[i])) * 32767, true);
      bytes.setInt16(46 + i * 4, Math.max(-1, Math.min(1, right[i])) * 32767, true);
    }
    let binary = "";
    const raw = new Uint8Array(bytes.buffer);
    for (let i = 0; i < raw.length; i += 0x8000) binary += String.fromCharCode(...raw.subarray(i, i + 0x8000));
    return { base64: btoa(binary), bar };
  },
  { BARS, INTENSITY },
);

const RAW = "trailer/footage/toybox-stroll.wav";
const OUT = "trailer/film/assets/audio/toybox-stroll.wav";
mkdirSync("trailer/footage", { recursive: true });
mkdirSync("trailer/film/assets/audio", { recursive: true });
writeFileSync(RAW, Buffer.from(base64, "base64"));
await browser.close();

// The game mixes its score quietly under play. A trailer wants about -16 LUFS with peaks under
// -1 dBTP: a fixed gain and a limiter that only touches the loudest drum hits. The fade is done
// here too: the engine's own stop() runs on a wall-clock timer, which an offline render outruns.
const fadeAt = ((FADE_FROM_BAR - 1) * bar).toFixed(3);
const level = spawnSync(
  "ffmpeg",
  ["-y", "-loglevel", "error", "-i", RAW]
    .concat(["-af", `volume=8.5dB,alimiter=limit=0.8:attack=3:release=60:level=disabled,afade=t=out:st=${fadeAt}:d=1.6`])
    .concat(["-ar", "48000", OUT]),
  { stdio: "inherit" },
);
if (level.status !== 0) throw new Error("ffmpeg failed to level the score");
console.log(`wrote ${OUT}`);
