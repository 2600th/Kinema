import type { EventBus } from "@core/EventBus";
import { shouldShowLandscapeHint } from "@core/mobilePlatform";
import type { Disposable } from "@core/types";
import { exitPointerLockIfSupported } from "@input/pointerLock";
import { DeathEffect } from "./components/DeathEffect";
import { DebugPanel } from "./components/DebugPanel";
import { FadeScreen } from "./components/FadeScreen";
import { HUD } from "./components/HUD";
import { LoadingScreen } from "./components/LoadingScreen";
import { ResultsCard } from "./components/ResultsCard";

/** Pause between the level being cleared and the results card sliding in. */
const RESULTS_DELAY_MS = 2200;

/**
 * DOM-based UI overlay manager.
 * Subscribes to EventBus events and manages UI components.
 */
export class UIManager implements Disposable {
  public readonly hud: HUD;
  public readonly fadeScreen: FadeScreen;
  public readonly debugPanel: DebugPanel;
  public readonly loadingScreen: LoadingScreen;
  private readonly deathEffect: DeathEffect;
  private readonly resultsCard: ResultsCard;
  private resultsTimer: ReturnType<typeof setTimeout> | null = null;

  private unsubscribers: (() => void)[] = [];
  private editorOpen = false;
  private overlayEl: HTMLElement | null = null;
  private hintEl: HTMLDivElement | null = null;
  private orientationHintEl: HTMLDivElement | null = null;
  private _onViewportMetricsChanged = this.updateOrientationHint.bind(this);

  constructor(private eventBus: EventBus) {
    let overlay = document.getElementById("ui-overlay");
    if (!overlay) {
      if (!document.body) {
        throw new Error("[UIManager] Missing #ui-overlay and document.body is unavailable.");
      }
      overlay = document.createElement("div");
      overlay.id = "ui-overlay";
      overlay.style.position = "fixed";
      overlay.style.inset = "0";
      overlay.style.pointerEvents = "none";
      document.body.appendChild(overlay);
      this.overlayEl = overlay;
      console.warn("[UIManager] #ui-overlay missing. Created fallback overlay element.");
    }

    this.hud = new HUD(overlay);
    this.fadeScreen = new FadeScreen(overlay);
    this.debugPanel = new DebugPanel(overlay, this.eventBus);
    this.loadingScreen = new LoadingScreen();
    this.deathEffect = new DeathEffect(this.eventBus);
    this.resultsCard = new ResultsCard(overlay, {
      onReplay: () => {
        this.hideResults();
        this.eventBus.emit("run:restartRequested", { reason: "replay" });
      },
      onContinue: () => this.hideResults(),
      onExit: () => {
        this.hideResults();
        this.eventBus.emit("run:exitRequested", undefined);
      },
    });

    // "Click to start" hint for audio activation
    this.createInteractionHint();
    this.createOrientationHint();

    // Wire events
    this.unsubscribers.push(
      this.eventBus.on("interaction:focusChanged", ({ id, label }) => {
        if (id && label) {
          this.hud.showPrompt(label);
        } else {
          this.hud.hidePrompt();
          this.hud.setHoldProgress(null);
        }
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("interaction:pickUp", () => this.hud.setAiming(true)),
      this.eventBus.on("interaction:throw", () => this.hud.setAiming(false)),
      this.eventBus.on("interaction:drop", () => this.hud.setAiming(false)),
      this.eventBus.on("player:respawned", () => this.hud.setAiming(false)),
      this.eventBus.on("level:unloaded", () => this.hud.setAiming(false)),
    );

    this.unsubscribers.push(
      this.eventBus.on("interaction:holdProgress", (payload) => {
        if (!payload) {
          this.hud.setHoldProgress(null);
          return;
        }
        this.hud.setHoldProgress(payload.progress);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("interaction:blocked", ({ reason }) => {
        this.hud.showStatus(reason, 1200);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("debug:toggle", () => {
        this.debugPanel.toggle();
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("objective:set", ({ text }) => {
        if (text) this.hud.setObjective(text);
        else this.hud.hideObjective();
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("objective:completed", ({ text }) => {
        this.hud.flashObjectiveComplete(text);
        this.hud.showStatus(`Objective complete: ${text}`);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("checkpoint:activated", () => {
        this.hud.showStatus("Checkpoint activated");
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("player:dying", ({ outOfHearts }) => {
        void this.deathEffect.play(outOfHearts);
      }),
      // Let the beacon and the victory dance land before the card covers them.
      this.eventBus.on("level:cleared", (stats) => {
        this.hud.showStatus("Course clear!");
        this.hud.hidePrompt();
        this.resultsTimer = setTimeout(() => {
          this.resultsTimer = null;
          exitPointerLockIfSupported();
          this.resultsCard.show(stats);
        }, RESULTS_DELAY_MS);
      }),
      this.eventBus.on("level:unloaded", () => this.hideResults()),
    );

    this.unsubscribers.push(
      this.eventBus.on("player:respawned", () => {
        this.hud.showStatus("Back in action");
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("loading:progress", ({ progress }) => {
        this.loadingScreen.setBuildProgress(progress);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("collectible:changed", ({ count }) => {
        this.hud.updateCollectibles(count);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("collectible:collected", ({ value }) => {
        this.hud.celebrateCollectible(value);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("health:changed", ({ current, max }) => {
        this.hud.updateHealth(current, max);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("player:damaged", ({ reason }) => {
        this.hud.flashDamage(reason);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("level:loaded", () => {
        if (!this.editorOpen) this.hud.showGameHUD();
      }),
      // The level editor has its own interface; the game's steps aside while it is open.
      this.eventBus.on("editor:opened", () => {
        this.editorOpen = true;
        document.body.classList.add("is-editing");
        this.hideResults();
        this.hud.hideGameHUD();
      }),
      this.eventBus.on("editor:closed", () => {
        this.editorOpen = false;
        document.body.classList.remove("is-editing");
        this.hud.showGameHUD();
      }),
      this.eventBus.on("editor:unavailable", () => {
        this.hud.showStatus("The level editor works on your own levels: Main menu, then Create Level", 4200);
      }),
    );

    this.unsubscribers.push(
      this.eventBus.on("level:unloaded", () => {
        this.hud.hideGameHUD();
      }),
    );
  }

  dispose(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this._onViewportMetricsChanged);
      window.removeEventListener("orientationchange", this._onViewportMetricsChanged);
      window.visualViewport?.removeEventListener("resize", this._onViewportMetricsChanged);
      window.visualViewport?.removeEventListener("scroll", this._onViewportMetricsChanged);
    }
    this.hud.dispose();
    this.fadeScreen.dispose();
    this.debugPanel.dispose();
    this.loadingScreen.dispose();
    this.deathEffect.dispose();
    this.hideResults();
    this.resultsCard.dispose();
    this.hintEl?.remove();
    this.orientationHintEl?.remove();
    this.overlayEl?.remove();
  }

  private createInteractionHint(): void {
    if (!document.body || typeof document.addEventListener !== "function") return;

    this.hintEl = document.createElement("div");
    const hint = this.hintEl;
    const touchFirst = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    hint.textContent = touchFirst ? "Tap to start" : "Click to start";
    hint.className = "kinema-ui-hint";

    document.body.appendChild(hint);

    const dismiss = (): void => {
      document.removeEventListener("pointerdown", dismiss);
      hint.style.opacity = "0";
      setTimeout(() => {
        hint.remove();
      }, 500);
    };
    document.addEventListener("pointerdown", dismiss);
  }

  private createOrientationHint(): void {
    if (!document.body || typeof window === "undefined") return;

    this.orientationHintEl = document.createElement("div");
    const hint = this.orientationHintEl;
    hint.className = "kinema-orientation-hint";
    hint.textContent = "Rotate to landscape for the best view";
    Object.assign(hint.style, {
      position: "fixed",
      left: "50%",
      top: "max(16px, env(safe-area-inset-top))",
      transform: "translateX(-50%)",
      padding: "10px 14px",
      borderRadius: "999px",
      border: "1px solid rgba(255,255,255,0.12)",
      background: "rgba(7, 10, 18, 0.82)",
      color: "#f5f7ff",
      fontFamily: "var(--font-display)",
      fontSize: "12px",
      fontWeight: "700",
      letterSpacing: "0.04em",
      textAlign: "center",
      pointerEvents: "none",
      opacity: "0",
      transition: "opacity 0.2s ease",
      zIndex: "1250",
      backdropFilter: "blur(14px)",
      boxShadow: "0 10px 30px rgba(0, 0, 0, 0.28)",
    } satisfies Partial<CSSStyleDeclaration>);
    hint.style.setProperty("-webkit-backdrop-filter", "blur(14px)");
    document.body.appendChild(hint);

    window.addEventListener("resize", this._onViewportMetricsChanged);
    window.addEventListener("orientationchange", this._onViewportMetricsChanged);
    window.visualViewport?.addEventListener("resize", this._onViewportMetricsChanged);
    window.visualViewport?.addEventListener("scroll", this._onViewportMetricsChanged);
    this.updateOrientationHint();
  }

  private updateOrientationHint(): void {
    if (!this.orientationHintEl || typeof window === "undefined") return;
    const visible = shouldShowLandscapeHint(window.navigator, window);
    this.orientationHintEl.style.opacity = visible ? "1" : "0";
  }

  private hideResults(): void {
    if (this.resultsTimer !== null) {
      clearTimeout(this.resultsTimer);
      this.resultsTimer = null;
    }
    this.resultsCard.hide();
  }
}
