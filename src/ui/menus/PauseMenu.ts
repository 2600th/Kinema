import { createMenuButton } from "./menuButton";

interface PauseMenuOptions {
  onResume: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onMainMenu: () => void;
}

export class PauseMenu {
  readonly id = "pause";
  readonly root: HTMLDivElement;

  constructor(private options: PauseMenuOptions) {
    this.root = document.createElement("div");
    this.root.className = "menu-screen menu-screen-hero";

    const title = document.createElement("h1");
    title.className = "menu-title";
    title.textContent = "Paused";
    this.root.appendChild(title);

    const resumeBtn = createMenuButton("Resume", this.options.onResume, "play");
    resumeBtn.classList.add("menu-button-primary");
    const settingsBtn = createMenuButton("Settings", this.options.onSettings, "settings");
    const helpBtn = createMenuButton("Help", this.options.onHelp, "help");
    const mainMenuBtn = createMenuButton("Main Menu", this.options.onMainMenu, "home");

    this.root.appendChild(resumeBtn);
    this.root.appendChild(settingsBtn);
    this.root.appendChild(helpBtn);
    this.root.appendChild(mainMenuBtn);
  }

  show(): void {
    this.root.classList.add("active");
  }

  hide(): void {
    this.root.classList.remove("active");
  }

  dispose(): void {
    this.root.remove();
  }
}
