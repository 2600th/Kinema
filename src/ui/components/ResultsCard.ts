import "./results.css";
import type { Disposable } from "@core/types";
import { easeOutCubic } from "@juice/easing";
import { formatRunTime, type RunStats, rateRun } from "@systems/LevelClearSystem";
import { UI_ICONS } from "../icons";

interface ResultsCardOptions {
  onReplay: () => void;
  onContinue: () => void;
  onExit: () => void;
}

const CONFETTI_COLORS = ["#ff5a5f", "#ffc531", "#2ed3e6", "#36d39a", "#a58bff", "#ffffff"];
const CONFETTI_COUNT = 70;
/** Seconds the stat numbers take to count up. */
const COUNT_SECONDS = 0.9;

const STAR_SVG =
  '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17.1l-5.7 3.1 1.2-6.4L2.8 9.3l6.4-.8L12 2.6Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * The end-of-level card: a shower of confetti, three medals that stamp in one by one, the run's
 * numbers counting up, and what to do next. The game keeps running behind it.
 */
export class ResultsCard implements Disposable {
  private readonly root: HTMLDivElement;
  private readonly confetti: HTMLDivElement;
  private readonly medals: HTMLDivElement;
  private readonly stats: HTMLDivElement;
  private countFrame = 0;

  constructor(
    parent: HTMLElement,
    private readonly options: ResultsCardOptions,
  ) {
    this.root = element("div", "results");
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "Course clear");
    this.confetti = element("div", "results-confetti");
    const card = element("div", "results-card");
    card.appendChild(element("h2", "results-title", "Course clear!"));
    this.medals = element("div", "results-medals");
    this.stats = element("div", "results-stats");
    const actions = element("div", "results-actions");
    actions.append(
      this.button("Play again", "play", "results-button is-primary", this.options.onReplay),
      this.button("Keep exploring", "levels", "results-button", this.options.onContinue),
      this.button("Main menu", "home", "results-button", this.options.onExit),
    );
    card.append(this.medals, this.stats, actions);
    this.root.append(this.confetti, card);
    parent.appendChild(this.root);
  }

  get visible(): boolean {
    return this.root.classList.contains("is-visible");
  }

  show(run: RunStats): void {
    this.medals.replaceChildren(
      ...rateRun(run).map((medal, index) => {
        const item = element("div", `results-medal${medal.earned ? " is-earned" : ""}`);
        item.style.setProperty("--medal-delay", `${0.35 + index * 0.28}s`);
        const badge = element("div", "results-medal-badge");
        badge.innerHTML = STAR_SVG;
        item.append(badge, element("div", "results-medal-label", medal.label));
        return item;
      }),
    );

    const coins = this.statRow("Coins", "coin");
    const time = this.statRow("Time", "time");
    const falls = this.statRow("Tumbles", "falls");
    this.stats.replaceChildren(coins.row, time.row, falls.row);

    this.spawnConfetti();
    this.root.classList.add("is-visible");

    const startedAt = performance.now();
    cancelAnimationFrame(this.countFrame);
    const tick = (now: number): void => {
      const t = easeOutCubic(Math.min(1, (now - startedAt - 500) / (COUNT_SECONDS * 1000)));
      const shown = Math.max(0, t);
      coins.value.textContent = `${Math.round(run.coins * shown)} / ${run.totalCoins}`;
      time.value.textContent = formatRunTime(run.seconds * shown);
      falls.value.textContent = String(Math.round(run.falls * shown));
      if (t < 1) this.countFrame = requestAnimationFrame(tick);
    };
    tick(startedAt);
  }

  hide(): void {
    cancelAnimationFrame(this.countFrame);
    this.root.classList.remove("is-visible");
    this.confetti.replaceChildren();
  }

  dispose(): void {
    this.hide();
    this.root.remove();
  }

  private button(label: string, icon: keyof typeof UI_ICONS, className: string, onClick: () => void) {
    const button = element("button", className);
    button.type = "button";
    const tile = element("span", "results-button-icon");
    tile.innerHTML = UI_ICONS[icon];
    button.append(tile, element("span", "results-button-label", label));
    button.addEventListener("click", onClick);
    return button;
  }

  private statRow(label: string, kind: string) {
    const row = element("div", `results-stat is-${kind}`);
    const value = element("div", "results-stat-value", "0");
    row.append(element("div", "results-stat-label", label), value);
    return { row, value };
  }

  private spawnConfetti(): void {
    const pieces: HTMLElement[] = [];
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      const piece = element("i", "results-confetti-piece");
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      piece.style.setProperty("--drift", `${(Math.random() - 0.5) * 220}px`);
      piece.style.setProperty("--spin", `${(Math.random() - 0.5) * 1400}deg`);
      piece.style.animationDelay = `${Math.random() * 0.9}s`;
      piece.style.animationDuration = `${2.2 + Math.random() * 1.6}s`;
      if (i % 3 === 0) piece.style.borderRadius = "50%";
      pieces.push(piece);
    }
    this.confetti.replaceChildren(...pieces);
  }
}
