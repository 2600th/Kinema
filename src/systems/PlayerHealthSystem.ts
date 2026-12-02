import type { EventBus } from "@core/EventBus";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import type * as THREE from "three";

export type DamageReason = "spike" | "enemy" | "fall";
/** `refill`: out of hearts, so the hero returns to the last checkpoint with a full set. */
export type DeathResolutionMode = "respawn" | "refill";

export interface PendingDeathResolution {
  mode: DeathResolutionMode;
  reason: DamageReason;
}

export interface HealthDebugState {
  current: number;
  max: number;
  invulnerable: boolean;
  invulnerabilityRemaining: number;
}

export interface DamageResult {
  accepted: boolean;
  deathTriggered: boolean;
  resolution: PendingDeathResolution | null;
}

const DEFAULT_HEARTS = 3;
const SPIKE_IFRAMES_SECONDS = 2.5;
/** Every this many coins collected in a run restores one heart (classic platformer economy). */
export const COINS_PER_HEART = 10;

export class PlayerHealthSystem implements RuntimeSystem {
  readonly id = "player-health";

  private currentHearts = DEFAULT_HEARTS;
  private readonly maxHearts = DEFAULT_HEARTS;
  private invulnerabilityRemaining = 0;
  private invulnerabilityReason: DamageReason | null = null;
  private pendingDeath: PendingDeathResolution | null = null;
  private readonly unsubs: (() => void)[] = [];

  constructor(private readonly eventBus: EventBus) {
    this.unsubs.push(
      eventBus.on("collectible:collected", ({ count, value, position }) => {
        // A big coin can jump the count past a multiple; crossing one is what earns the heart.
        const before = Math.floor((count - value) / COINS_PER_HEART);
        if (Math.floor(count / COINS_PER_HEART) > before) this.heal(position);
      }),
    );
  }

  setupLevel(): void {
    this.resetHearts();
  }

  setupCustomLevel(): void {
    this.resetHearts();
  }

  setupStation(_key?: string): void {
    this.resetHearts();
  }

  teardownLevel(): void {
    this.setInvulnerability(0, null);
    this.pendingDeath = null;
  }

  fixedUpdate(dt: number): void {
    if (this.invulnerabilityRemaining <= 0) {
      return;
    }
    const remaining = Math.max(0, this.invulnerabilityRemaining - dt);
    this.setInvulnerability(remaining, remaining > 0 ? this.invulnerabilityReason : null);
  }

  getHealthState(): HealthDebugState {
    return {
      current: this.currentHearts,
      max: this.maxHearts,
      invulnerable: this.invulnerabilityRemaining > 0,
      invulnerabilityRemaining: this.invulnerabilityRemaining,
    };
  }

  isInvulnerable(): boolean {
    return this.invulnerabilityRemaining > 0;
  }

  applySpikeDamage(position: THREE.Vector3): DamageResult {
    if (this.pendingDeath || this.isInvulnerable()) {
      return { accepted: false, deathTriggered: false, resolution: null };
    }

    return this.applyDamage("spike", position, true);
  }

  /** Contact damage from a creature; grants the same invulnerability window as spikes. */
  applyEnemyDamage(position: THREE.Vector3): DamageResult {
    if (this.pendingDeath || this.isInvulnerable()) {
      return { accepted: false, deathTriggered: false, resolution: null };
    }

    return this.applyDamage("enemy", position, true);
  }

  applyFallDamage(position: THREE.Vector3): DamageResult {
    if (this.pendingDeath) {
      return { accepted: false, deathTriggered: false, resolution: null };
    }

    return this.applyDamage("fall", position, false);
  }

  consumePendingDeathResolution(): PendingDeathResolution | null {
    const pending = this.pendingDeath;
    this.pendingDeath = null;
    return pending ? { ...pending } : null;
  }

  /** Give back every heart (after a knock-out sends the hero to the checkpoint). */
  refill(): void {
    this.resetHearts();
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    this.setInvulnerability(0, null);
    this.pendingDeath = null;
  }

  private heal(position: THREE.Vector3): void {
    if (this.pendingDeath || this.currentHearts >= this.maxHearts) return;
    this.currentHearts += 1;
    this.eventBus.emit("health:changed", { current: this.currentHearts, max: this.maxHearts });
    this.eventBus.emit("player:healed", {
      current: this.currentHearts,
      max: this.maxHearts,
      position: position.clone(),
    });
  }

  private resetHearts(): void {
    this.currentHearts = this.maxHearts;
    this.setInvulnerability(0, null);
    this.pendingDeath = null;
    this.eventBus.emit("health:changed", { current: this.currentHearts, max: this.maxHearts });
  }

  private applyDamage(reason: DamageReason, position: THREE.Vector3, grantsIFrames: boolean): DamageResult {
    this.currentHearts = Math.max(0, this.currentHearts - 1);
    this.eventBus.emit("health:changed", { current: this.currentHearts, max: this.maxHearts });

    if (this.currentHearts <= 0) {
      this.setInvulnerability(0, null);
      this.pendingDeath = { mode: "refill", reason };
      this.eventBus.emit("player:dying", { reason, outOfHearts: true });
      return { accepted: true, deathTriggered: true, resolution: { ...this.pendingDeath } };
    }

    if (grantsIFrames) {
      this.setInvulnerability(SPIKE_IFRAMES_SECONDS, reason);
      this.pendingDeath = null;
    } else {
      this.setInvulnerability(0, null);
      this.pendingDeath = { mode: "respawn", reason };
    }

    this.eventBus.emit("player:damaged", {
      current: this.currentHearts,
      max: this.maxHearts,
      reason,
      position: position.clone(),
    });

    if (!grantsIFrames) {
      this.eventBus.emit("player:dying", { reason, outOfHearts: false });
    }

    return {
      accepted: true,
      deathTriggered: !grantsIFrames,
      resolution: this.pendingDeath ? { ...this.pendingDeath } : null,
    };
  }

  private setInvulnerability(remaining: number, reason: DamageReason | null): void {
    const nextRemaining = Math.max(0, remaining);
    const nextReason = nextRemaining > 0 ? reason : null;
    const prevActive = this.invulnerabilityRemaining > 0;
    const nextActive = nextRemaining > 0;
    const shouldEmit = prevActive !== nextActive || (nextActive && this.invulnerabilityReason !== nextReason);

    this.invulnerabilityRemaining = nextRemaining;
    this.invulnerabilityReason = nextReason;

    if (!shouldEmit) {
      return;
    }

    this.eventBus.emit("player:invulnerabilityChanged", {
      active: nextActive,
      remaining: this.invulnerabilityRemaining,
      reason: this.invulnerabilityReason,
    });
  }
}
