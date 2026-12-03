import type { AudioController } from "@audio/AudioManager";
import type { OrbitFollowCamera } from "@camera/OrbitFollowCamera";
import type { EventBus } from "@core/EventBus";
import type { GameLoop } from "@core/GameLoop";
import type { UserSettingsStore } from "@core/UserSettings";
import type { InputManager } from "@input/InputManager";
import { exitPointerLockIfSupported } from "@input/pointerLock";
import { LevelSaveStore } from "@level/LevelSaveStore";
import { SHOWCASE_COURSE_KEY, type ShowcaseStationKey } from "@level/ShowcaseLayout";
import type { RendererManager } from "@renderer/RendererManager";
import { CreateLevelMenu } from "./CreateLevelMenu";
import { HelpMenu } from "./HelpMenu";
import { MainMenu } from "./MainMenu";
import { PauseMenu } from "./PauseMenu";
import { SandboxMenu } from "./SandboxMenu";
import { SettingsMenu } from "./SettingsMenu";
import "./menus.css";

interface MenuScreen {
  readonly id: string;
  readonly root: HTMLElement;
  show(): void;
  hide(): void;
  dispose(): void;
}

export class MenuManager {
  private overlay: HTMLDivElement;
  private stack: MenuScreen[] = [];
  private resumeOnClose = false;
  private backgroundTimer: number | null = null;
  private lastBgRender = 0;
  private unsubs: (() => void)[] = [];

  private mainMenu: MainMenu;
  private pauseMenu: PauseMenu;
  private settingsMenu: SettingsMenu;
  private sandboxMenu: SandboxMenu;
  private createLevelMenu: CreateLevelMenu;
  private helpMenu: HelpMenu;
  private _onOverlayClick = this.handleOverlayClick.bind(this);

  constructor(
    private eventBus: EventBus,
    private gameLoop: GameLoop,
    private renderer: RendererManager,
    settings: UserSettingsStore,
    private inputManager: InputManager,
    camera: OrbitFollowCamera,
    audioManager: AudioController,
    private onPlay: () => Promise<void>,
    private onPlayLevel: (key: string) => Promise<void>,
    private onPlayStation: (key: ShowcaseStationKey) => Promise<void>,
    private onReturnToMainMenu: () => Promise<void>,
    private onCreateLevel?: () => Promise<void>,
    private onEditLevel?: (key: string) => Promise<void>,
  ) {
    this.overlay = document.createElement("div");
    this.overlay.className = "menu-overlay";
    this.overlay.addEventListener("click", this._onOverlayClick);
    document.body.appendChild(this.overlay);
    this.addSkyBackdrop();

    this.helpMenu = new HelpMenu({
      onBack: () => this.pop(),
    });
    this.mainMenu = new MainMenu({
      onPlayLevel: () => void this.handleStartRun(() => this.onPlayStation(SHOWCASE_COURSE_KEY)),
      onSandbox: () => this.push(this.sandboxMenu),
      onCreateLevel: () => this.openCreateLevel(),
      onSettings: () => this.push(this.settingsMenu),
      onHelp: () => this.push(this.helpMenu),
      onQuit: () => this.handleQuit(),
    });
    this.pauseMenu = new PauseMenu({
      onResume: () => this.pop(),
      onSettings: () => this.push(this.settingsMenu),
      onHelp: () => this.push(this.helpMenu),
      onMainMenu: () => void this.handleReturnToMainMenu(),
    });
    this.settingsMenu = new SettingsMenu({
      settings,
      inputManager,
      camera,
      renderer: this.renderer,
      audioManager,
      eventBus: this.eventBus,
      onBack: () => this.pop(),
    });
    this.sandboxMenu = new SandboxMenu({
      onPlayAll: () => void this.handleStartRun(this.onPlay),
      onSelectStation: (key) => void this.handleStartRun(() => this.onPlayStation(key)),
      onBack: () => this.pop(),
    });
    this.createLevelMenu = new CreateLevelMenu({
      onNewLevel: () => void this.handleCreateLevel(),
      onEditLevel: (key) => void this.handleOpenEditor(() => this.onEditLevel?.(key)),
      onPlayLevel: (key) => void this.handleStartRun(() => this.onPlayLevel(key)),
      onBack: () => this.pop(),
    });

    // Wire UI audio to all menu screens
    this.wireButtonAudio(this.mainMenu.root);
    this.wireButtonAudio(this.pauseMenu.root);
    this.wireButtonAudio(this.settingsMenu.root);
    this.wireButtonAudio(this.sandboxMenu.root);
    this.wireButtonAudio(this.createLevelMenu.root);
    this.wireButtonAudio(this.helpMenu.root);

    this.unsubs.push(
      this.eventBus.on("run:exitRequested", () => void this.handleReturnToMainMenu()),
      this.eventBus.on("menu:toggle", () => {
        if (!this.stack.length) {
          if (this.gameLoop.isRunning()) {
            this.push(this.pauseMenu);
          }
          return;
        }
        const top = this.stack[this.stack.length - 1];
        if (top.id === "main") return;
        this.pop();
      }),
    );
  }

  showMainMenu(): void {
    this.push(this.mainMenu);
  }

  isMenuOpen(): boolean {
    return this.stack.length > 0;
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    this.mainMenu.dispose();
    this.pauseMenu.dispose();
    this.settingsMenu.dispose();
    this.sandboxMenu.dispose();
    this.createLevelMenu.dispose();
    this.helpMenu.dispose();
    this.overlay.removeEventListener("click", this._onOverlayClick);
    this.overlay.remove();
    this.stopBackgroundLoop();
  }

  private push(screen: MenuScreen): void {
    if (!this.overlay.contains(screen.root)) {
      this.overlay.appendChild(screen.root);
    }
    if (this.stack.length === 0) {
      this.overlay.classList.add("active");
      this.resumeOnClose = this.gameLoop.isRunning();
      // Over live gameplay the overlay tints and blurs the frozen frame instead of hiding it.
      this.overlay.classList.toggle("in-game", this.resumeOnClose);
      if (this.resumeOnClose) {
        this.gameLoop.stop();
      } else {
        this.startBackgroundLoop();
      }
      exitPointerLockIfSupported();
    }
    if (this.stack.length > 0) {
      this.stack[this.stack.length - 1].hide();
    }
    this.stack.push(screen);
    screen.show();
    this.eventBus.emit("menu:opened", { screen: screen.id });
  }

  private pop(): void {
    if (!this.stack.length) return;
    const screen = this.stack.pop()!;
    screen.hide();
    if (this.stack.length > 0) {
      this.stack[this.stack.length - 1].show();
    }
    if (this.stack.length === 0) {
      this.overlay.classList.remove("active");
      this.eventBus.emit("menu:closed", undefined);
      this.stopBackgroundLoop();
      if (this.resumeOnClose) {
        this.gameLoop.start();
        void this.requestPointerLock();
      }
      this.resumeOnClose = false;
    }
  }

  private async handleStartRun(start: () => Promise<void>): Promise<void> {
    // Close menus BEFORE starting the heavy level load so the loading screen
    // (appended to document.body) is clearly visible, not hidden behind the menu.
    while (this.stack.length) {
      this.pop();
    }
    this.resumeOnClose = false;
    await start();
    void this.requestPointerLock();
    if (!this.gameLoop.isRunning()) {
      this.gameLoop.start();
    }
  }

  /** New or existing? Only asked when a saved level exists; otherwise straight to a new level. */
  private openCreateLevel(): void {
    if (LevelSaveStore.list().length > 0) {
      this.push(this.createLevelMenu);
    } else {
      void this.handleCreateLevel();
    }
  }

  private async handleCreateLevel(): Promise<void> {
    await this.handleOpenEditor(() => this.onCreateLevel?.());
  }

  /** Start a level that opens in the editor: menus close first, and the cursor stays free. */
  private async handleOpenEditor(start: () => Promise<void> | undefined): Promise<void> {
    while (this.stack.length) {
      this.pop();
    }
    this.resumeOnClose = false;
    await start();
    if (!this.gameLoop.isRunning()) {
      this.gameLoop.start();
    }
    // Don't request pointer lock — editor needs free cursor
  }

  private async handleReturnToMainMenu(): Promise<void> {
    await this.onReturnToMainMenu();
    this.resumeOnClose = false;
    while (this.stack.length) {
      this.pop();
    }
    this.showMainMenu();
  }

  private handleQuit(): void {
    try {
      window.close();
    } catch {
      alert("Close the tab to exit.");
    }
  }

  private bgLoop = (now: number): void => {
    if (this.backgroundTimer === null) return;
    this.backgroundTimer = requestAnimationFrame(this.bgLoop);
    if (now - this.lastBgRender > 1000 / 15) {
      this.renderer.render();
      this.lastBgRender = now;
    }
  };

  private startBackgroundLoop(): void {
    if (this.backgroundTimer !== null) return;
    this.backgroundTimer = requestAnimationFrame(this.bgLoop);
  }

  private stopBackgroundLoop(): void {
    if (this.backgroundTimer === null) return;
    cancelAnimationFrame(this.backgroundTimer);
    this.backgroundTimer = null;
  }

  private wireButtonAudio(container: HTMLElement): void {
    let lastHovered: Element | null = null;
    container.addEventListener("mouseover", (e) => {
      const btn = (e.target as Element).closest('button, [role="button"]');
      if (btn && btn !== lastHovered) {
        lastHovered = btn;
        this.eventBus.emit("ui:hover", undefined);
      }
    });
    container.addEventListener("mouseout", (e) => {
      const btn = (e.target as Element).closest('button, [role="button"]');
      if (btn === lastHovered) lastHovered = null;
    });
    container.addEventListener("click", (e) => {
      if ((e.target as Element).closest('button, [role="button"]')) {
        this.eventBus.emit("ui:click", undefined);
      }
    });
  }

  private handleOverlayClick(event: MouseEvent): void {
    if (!this.resumeOnClose || this.stack.length === 0) return;

    const top = this.stack[this.stack.length - 1];
    if (top.id === "main") return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('button, input, select, textarea, label, a, [role="button"]')) return;

    const isBackdropClick = target === this.overlay;
    const isPauseCardClick = top.id === "pause" && top.root.contains(target);
    if (!isBackdropClick && !isPauseCardClick) return;

    event.preventDefault();
    this.pop();
  }

  /** Toy-box sky with drifting cotton clouds, drawn in CSS so it shows before any level loads. */
  private addSkyBackdrop(): void {
    const backdrop = document.createElement("div");
    backdrop.className = "menu-backdrop";
    const clouds = [
      { x: "6%", y: "14%", scale: 1.1, duration: "70s", delay: "-12s" },
      { x: "62%", y: "8%", scale: 0.8, duration: "85s", delay: "-40s" },
      { x: "78%", y: "58%", scale: 1.35, duration: "95s", delay: "-25s" },
      { x: "-4%", y: "70%", scale: 1.5, duration: "110s", delay: "-60s" },
      { x: "34%", y: "84%", scale: 1.2, duration: "90s", delay: "-5s" },
    ];
    for (const cloud of clouds) {
      const el = document.createElement("div");
      el.className = "menu-cloud";
      el.style.left = cloud.x;
      el.style.top = cloud.y;
      el.style.setProperty("--cloud-scale", String(cloud.scale));
      el.style.setProperty("--cloud-duration", cloud.duration);
      el.style.setProperty("--cloud-delay", cloud.delay);
      backdrop.appendChild(el);
    }
    this.overlay.appendChild(backdrop);
  }

  private async requestPointerLock(): Promise<void> {
    try {
      await this.inputManager.requestPointerLock({ preferRaw: false });
    } catch {
      // Pointer lock may fail without user gesture; ignore.
    }
  }
}
