import type { Disposable } from "@core/types";
import "./loading.css";

const LOADING_TIPS = [
  "Hold jump for a higher hop, tap it for a short one.",
  "Press jump again in mid-air for a double jump.",
  "Grab boxes with F and pull them around.",
  "Coins picked up in a row climb in pitch.",
  "Sprint into a jump to leap higher.",
];

/** The share of the bar a level's build fills; compiling its shaders fills the rest. */
const BUILD_SHARE = 0.6;

/**
 * Loading screen shown while a level builds. Styles live in loading.css; all motion is
 * transform/opacity so it stays smooth while the main thread is busy.
 */
export class LoadingScreen implements Disposable {
  private readonly container: HTMLDivElement;
  private readonly barFill: HTMLDivElement;
  private readonly tip: HTMLDivElement;
  private tipIndex = Math.floor(Math.random() * LOADING_TIPS.length);

  constructor() {
    this.container = document.createElement("div");
    this.container.className = "loading-screen";
    this.container.setAttribute("role", "progressbar");
    this.container.setAttribute("aria-label", "Loading level");
    this.container.setAttribute("aria-valuemin", "0");
    this.container.setAttribute("aria-valuemax", "100");

    const clouds = [
      { top: "16%", delay: "-4s", scale: 1 },
      { top: "64%", delay: "-15s", scale: 1.3 },
      { top: "36%", delay: "-21s", scale: 0.8 },
    ];
    for (const cloud of clouds) {
      const el = document.createElement("div");
      el.className = "loading-cloud";
      el.style.top = cloud.top;
      el.style.animationDelay = cloud.delay;
      el.style.scale = String(cloud.scale);
      this.container.appendChild(el);
    }

    const content = document.createElement("div");
    content.className = "loading-content";

    const coin = document.createElement("div");
    coin.className = "loading-coin";
    coin.textContent = "★";
    coin.setAttribute("aria-hidden", "true");

    const logo = document.createElement("div");
    logo.className = "loading-logo";
    logo.textContent = "Kinema";

    const track = document.createElement("div");
    track.className = "loading-track";
    this.barFill = document.createElement("div");
    this.barFill.className = "loading-fill";
    track.appendChild(this.barFill);

    const status = document.createElement("div");
    status.className = "loading-status";
    status.textContent = "Building level";

    this.tip = document.createElement("div");
    this.tip.className = "loading-tip";

    content.append(coin, logo, track, status, this.tip);
    this.container.appendChild(content);
  }

  show(): Promise<void> {
    this.tip.textContent = LOADING_TIPS[this.tipIndex];
    this.tipIndex = (this.tipIndex + 1) % LOADING_TIPS.length;
    this.setProgress(0);
    document.body.appendChild(this.container);
    void this.container.offsetHeight;
    this.container.classList.add("is-visible");
    return new Promise((resolve) => setTimeout(resolve, 250));
  }

  hide(): Promise<void> {
    this.container.classList.remove("is-visible");
    return new Promise((resolve) => {
      setTimeout(() => {
        this.container.remove();
        resolve();
      }, 400);
    });
  }

  /** How far the level's build is, 0 to 1: the first part of the bar. */
  setBuildProgress(value: number): void {
    this.setProgress(value * BUILD_SHARE);
  }

  /** How far the shader compile that follows the build is, 0 to 1: the rest of the bar. */
  setCompileProgress(value: number): void {
    this.setProgress(BUILD_SHARE + (1 - BUILD_SHARE) * value);
  }

  setProgress(value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.barFill.style.transform = `scaleX(${clamped})`;
    this.container.setAttribute("aria-valuenow", String(Math.round(clamped * 100)));
  }

  dispose(): void {
    this.container.remove();
  }
}
