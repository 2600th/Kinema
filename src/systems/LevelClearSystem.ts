import type { EventBus } from "@core/EventBus";
import type { RuntimeSystem } from "@core/RuntimeSystem";

export interface RunStats {
  coins: number;
  totalCoins: number;
  seconds: number;
  falls: number;
}

export interface RunMedal {
  id: "finish" | "coins" | "flawless";
  label: string;
  earned: boolean;
}

/** The three medals of a run: reaching the end, finding every coin, and never going down. */
export function rateRun(stats: RunStats): RunMedal[] {
  return [
    { id: "finish", label: "Course clear", earned: true },
    { id: "coins", label: "Every coin", earned: stats.totalCoins > 0 && stats.coins >= stats.totalCoins },
    { id: "flawless", label: "No tumbles", earned: stats.falls === 0 },
  ];
}

/** 83.4 -> "1:23". */
export function formatRunTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * Keeps the numbers of the current run (time, coins, tumbles) and announces `level:cleared`
 * once, when the level's last objective is completed.
 */
export class LevelClearSystem implements RuntimeSystem {
  readonly id = "level-clear";

  private seconds = 0;
  private coins = 0;
  private falls = 0;
  private cleared = false;
  private readonly unsubs: (() => void)[] = [];

  constructor(
    private readonly eventBus: EventBus,
    private readonly getTotalCoins: () => number,
  ) {
    this.unsubs.push(
      eventBus.on("collectible:collected", ({ count }) => {
        this.coins = count;
      }),
      eventBus.on("player:dying", () => {
        if (!this.cleared) this.falls += 1;
      }),
      eventBus.on("objective:allCompleted", () => {
        if (this.cleared) return;
        this.cleared = true;
        this.eventBus.emit("level:cleared", this.getStats());
      }),
    );
  }

  setupLevel(): void {
    this.reset();
  }

  setupStation(): void {
    this.reset();
  }

  setupCustomLevel(): void {
    this.reset();
  }

  fixedUpdate(dt: number): void {
    if (!this.cleared) this.seconds += dt;
  }

  getStats(): RunStats {
    return { coins: this.coins, totalCoins: this.getTotalCoins(), seconds: this.seconds, falls: this.falls };
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
  }

  private reset(): void {
    this.seconds = 0;
    this.coins = 0;
    this.falls = 0;
    this.cleared = false;
  }
}
