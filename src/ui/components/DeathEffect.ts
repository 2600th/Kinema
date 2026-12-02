import type { EventBus } from "@core/EventBus";
import type { Disposable } from "@core/types";

const IRIS_CLOSE_MS = 400;
const IRIS_HOLD_MS = 500;
/** Out of hearts: hold long enough to watch them refill. */
const IRIS_REFILL_HOLD_MS = 1500;
const IRIS_OPEN_MS = 400;
const PARTICLE_COLORS = ["#ff5a5f", "#ffc531", "#2ed3e6", "#36d39a"];
const HEART_SVG =
  '<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"><path d="M12 20.6 4.3 13a5 5 0 0 1 7.1-7.1l.6.6.6-.6A5 5 0 0 1 19.7 13L12 20.6Z" fill="currentColor"/></svg>';
const STAR_SVG =
  '<svg viewBox="0 0 48 48" width="72" height="72" aria-hidden="true"><path d="M24 6l4.6 11.2L40 19l-8.6 7.6L34 38l-10-6-10 6 2.6-11.4L8 19l11.4-1.8L24 6Z" fill="#ffc531" stroke="#e09a00" stroke-width="3" stroke-linejoin="round"/></svg>';
const PARTICLE_COUNT = 14;

/**
 * Iris wipe for a tumble.
 * 1) A circle closes on the hero
 * 2) Holds while the respawn happens: a spinning star, or (out of hearts) the hearts refilling
 * 3) The circle opens again with a burst
 */
export class DeathEffect implements Disposable {
  private overlay: HTMLDivElement;
  private playing = false;

  constructor(private eventBus: EventBus) {
    this.overlay = document.getElementById("ui-overlay") as HTMLDivElement;
    this.injectStyles();
  }

  /** Full iris wipe sequence. Returns when fully open again. */
  async play(outOfHearts = false): Promise<void> {
    if (this.playing) return;
    this.playing = true;

    const container = this.createContainer(outOfHearts);
    this.overlay.appendChild(container);

    // Phase 1: iris close
    void container.offsetHeight; // force reflow
    const mask = container.querySelector(".iris-mask") as HTMLDivElement;
    mask.style.setProperty("--iris-size", "0%");

    await this.wait(IRIS_CLOSE_MS);

    // Show icon at center during hold
    const icon = container.querySelector(".iris-icon") as HTMLDivElement;
    icon.style.opacity = "1";
    icon.style.transform = "translate(-50%, -50%) scale(1)";

    // Signal that screen is black — Game.ts listens to respawn now
    this.eventBus.emit("player:deathMidpoint", undefined);

    await this.wait(outOfHearts ? IRIS_REFILL_HOLD_MS : IRIS_HOLD_MS);

    // Phase 2: iris open
    icon.style.opacity = "0";
    icon.style.transform = "translate(-50%, -50%) scale(0.5)";
    mask.style.setProperty("--iris-size", "150%");

    // Burst particles as iris opens
    this.burstParticles();

    await this.wait(IRIS_OPEN_MS);

    container.remove();
    this.playing = false;
  }

  dispose(): void {
    document.getElementById("iris-wipe-style")?.remove();
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  private injectStyles(): void {
    if (document.getElementById("iris-wipe-style")) return;
    const style = document.createElement("style");
    style.id = "iris-wipe-style";
    style.textContent = `
      .iris-container {
        position: fixed;
        inset: 0;
        z-index: 1100;
        pointer-events: none;
      }
      .iris-mask {
        --iris-size: 150%;
        position: absolute;
        inset: 0;
        background: radial-gradient(circle at 50% 50%, transparent var(--iris-size), #1c2748 var(--iris-size));
        transition: --iris-size ${IRIS_CLOSE_MS}ms cubic-bezier(0.4, 0, 0.2, 1);
      }
      @property --iris-size {
        syntax: '<percentage>';
        initial-value: 150%;
        inherits: false;
      }
      .iris-icon {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%) scale(0.5);
        opacity: 0;
        transition: opacity 200ms ease, transform 200ms ease;
        z-index: 1;
        display: grid;
        justify-items: center;
        gap: 14px;
        color: #fff;
        font-family: var(--font-display);
        font-size: clamp(20px, 4vw, 28px);
        font-weight: 600;
        text-align: center;
      }
      .iris-star {
        animation: irisStarSpin 0.9s cubic-bezier(0.22, 1, 0.36, 1);
        filter: drop-shadow(0 4px 0 rgba(0, 0, 0, 0.25));
      }
      .iris-hearts {
        display: flex;
        gap: 10px;
      }
      .iris-heart {
        color: #48557f;
        animation: irisHeartRefill 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        animation-delay: calc(0.35s + var(--i) * 0.28s);
      }
      @keyframes irisStarSpin {
        from { transform: rotate(-200deg) scale(0.3); }
        to { transform: none; }
      }
      @keyframes irisHeartRefill {
        0% { transform: scale(1); color: #48557f; }
        40% { transform: scale(1.5); color: #ff4d6d; }
        100% { transform: scale(1); color: #ff4d6d; filter: drop-shadow(0 3px 0 #c9284a); }
      }
      @keyframes deathParticleBurst {
        0% {
          transform: translate(-50%, -50%) translate(0, 0) scale(1);
          opacity: 1;
        }
        100% {
          transform: translate(-50%, -50%) translate(var(--dx), var(--dy)) scale(0.3);
          opacity: 0;
        }
      }
    `;
    document.head.appendChild(style);
  }

  private createContainer(outOfHearts: boolean): HTMLDivElement {
    const container = document.createElement("div");
    container.className = "iris-container";

    const mask = document.createElement("div");
    mask.className = "iris-mask";
    mask.style.setProperty("--iris-size", "150%");
    container.appendChild(mask);

    const icon = document.createElement("div");
    icon.className = "iris-icon";
    if (outOfHearts) {
      const hearts = document.createElement("div");
      hearts.className = "iris-hearts";
      for (let i = 0; i < 3; i++) {
        const heart = document.createElement("span");
        heart.className = "iris-heart";
        heart.style.setProperty("--i", String(i));
        heart.innerHTML = HEART_SVG;
        hearts.appendChild(heart);
      }
      const caption = document.createElement("div");
      caption.textContent = "Back to the last flag!";
      icon.append(hearts, caption);
    } else {
      const star = document.createElement("div");
      star.className = "iris-star";
      star.innerHTML = STAR_SVG;
      icon.appendChild(star);
    }
    container.appendChild(icon);

    return container;
  }

  private burstParticles(): void {
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const angle = (Math.PI * 2 * i) / PARTICLE_COUNT + (Math.random() - 0.5) * 0.5;
      const dist = 80 + Math.random() * 120;
      const size = 4 + Math.random() * 4;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist;

      const particle = document.createElement("div");
      Object.assign(particle.style, {
        position: "fixed",
        left: "50%",
        top: "50%",
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "50%",
        background: PARTICLE_COLORS[i % PARTICLE_COLORS.length],
        boxShadow: `0 0 6px ${PARTICLE_COLORS[i % PARTICLE_COLORS.length]}88`,
        zIndex: "1101",
        pointerEvents: "none",
        animation: `deathParticleBurst 400ms ease-out forwards`,
      });
      particle.style.setProperty("--dx", `${dx}px`);
      particle.style.setProperty("--dy", `${dy}px`);

      this.overlay.appendChild(particle);
      setTimeout(() => particle.remove(), 400);
    }
  }
}
