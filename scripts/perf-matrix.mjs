/**
 * Frame-rate matrix across emulated device classes, on this machine's real GPU.
 *
 *   npm run dev            (in another terminal)
 *   node scripts/perf-matrix.mjs [baseUrl] [--webgl]
 *
 * Each row loads Sky Garden Run with a viewport, pixel ratio and CPU slowdown standing in for a
 * device class, then measures frame times at two viewpoints. The GPU is NOT throttled, so the
 * phone rows show how the CPU side and the auto quality tier behave, not what a phone's GPU
 * will deliver: treat them as a floor check, and test on real hardware before shipping.
 */
import { chromium } from "@playwright/test";

const WEBGL = process.argv.includes("--webgl");
const BASE = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "http://localhost:5173";
const SAMPLE_MS = 5000;

const PROFILES = [
  { name: "Desktop 1080p", viewport: { width: 1920, height: 1080 }, dpr: 1, cpu: 1 },
  { name: "Laptop 768p, CPU 4x slower", viewport: { width: 1366, height: 768 }, dpr: 1, cpu: 4 },
  { name: "Phone landscape, CPU 4x slower", viewport: { width: 844, height: 390 }, dpr: 3, cpu: 4, mobile: true },
  { name: "Budget phone, CPU 6x slower", viewport: { width: 740, height: 360 }, dpr: 2, cpu: 6, mobile: true },
];

/** Course-local viewpoints: [label, x, y, z, pitch, yaw]. */
const VIEWS = [
  ["start", 0, 0, 2, 0.2, 0],
  ["garden", 4, 1, -50, 0.25, 0.9],
];

const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";

const browser = await chromium.launch({
  headless: true,
  // Headless Chromium ships without the DXC shader compiler, and without it WebGPU has no device
  // on Windows and the game falls back to WebGL2. Pass --webgl to measure that fallback instead.
  args: ["--use-angle=d3d11", "--enable-gpu", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist"].concat(
    WEBGL ? [] : ["--disable-dawn-features=use_dxc"],
  ),
});

const rows = [];
for (const profile of PROFILES) {
  const context = await browser.newContext({
    viewport: profile.viewport,
    deviceScaleFactor: profile.dpr,
    isMobile: Boolean(profile.mobile),
    hasTouch: Boolean(profile.mobile),
    ...(profile.mobile ? { userAgent: MOBILE_UA } : {}),
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });

  const started = Date.now();
  await page.goto(`${BASE}/?station=adventure`, { waitUntil: "domcontentloaded" });
  // The test hooks exist only on the dev server; a production build is sampled where it spawns.
  await page.locator("canvas").waitFor({ state: "visible", timeout: 180_000 });
  await page.waitForFunction(() => !document.querySelector(".loading-screen"), undefined, { timeout: 180_000 });
  const hooks = await page.evaluate(() => Boolean(window.__KINEMA__));
  if (hooks) await page.evaluate(() => window.__KINEMA__.waitFor("p.isGrounded === true", 120_000));
  const loadSeconds = (Date.now() - started) / 1000;

  const views = [];
  for (const [label, x, y, z, pitch, yaw] of hooks ? VIEWS : [VIEWS[0]]) {
    if (hooks) await page.evaluate(
      ([x, y, z, pitch, yaw]) => {
        const api = window.__KINEMA__;
        api.forcePlayerPosition({ x, y: -1 + y + 0.7, z: -360 + z });
        api.setCameraLook(pitch, yaw);
      },
      [x, y, z, pitch, yaw],
    );
    // Let the adaptive resolution settle before sampling.
    await page.waitForTimeout(4000);
    const sample = await page.evaluate(
      (ms) =>
        new Promise((resolve) => {
          const times = [];
          let last = performance.now();
          const begin = last;
          const tick = (now) => {
            times.push(now - last);
            last = now;
            if (now - begin < ms) requestAnimationFrame(tick);
            else {
              times.sort((a, b) => a - b);
              const mean = times.reduce((sum, t) => sum + t, 0) / times.length;
              resolve({ fps: 1000 / mean, low: 1000 / times[Math.floor(times.length * 0.99)] });
            }
          };
          requestAnimationFrame(tick);
        }),
      SAMPLE_MS,
    );
    views.push({ label, ...sample });
  }
  const flags = hooks ? await page.evaluate(() => window.__KINEMA__.getRendererDebugFlags()) : null;
  const state = { profile: flags?.graphicsProfile ?? "auto", backend: flags?.activeBackend ?? "unknown" };
  rows.push({ profile, loadSeconds, views, state });
  await context.close();
}
await browser.close();

console.log("| Device class | Renderer | Auto profile | Load | Start view (avg / 1% low) | Garden view (avg / 1% low) |");
console.log("| --- | --- | --- | --- | --- | --- |");
for (const row of rows) {
  const cell = (view) => (view ? `${view.fps.toFixed(0)} / ${view.low.toFixed(0)} fps` : "n/a");
  const size = `${row.profile.viewport.width}x${row.profile.viewport.height}@${row.profile.dpr}x`;
  console.log(
    `| ${row.profile.name} (${size}) | ${row.state.backend} | ${JSON.stringify(row.state.profile).replace(/"/g, "")} | ${row.loadSeconds.toFixed(1)} s | ${cell(row.views[0])} | ${cell(row.views[1])} |`,
  );
}
