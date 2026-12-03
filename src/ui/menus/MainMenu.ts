import { createMenuButton } from "./menuButton";

interface MainMenuOptions {
  onPlayLevel: () => void;
  onSandbox: () => void;
  onCreateLevel: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onQuit: () => void;
}

export class MainMenu {
  readonly id = "main";
  readonly root: HTMLDivElement;

  constructor(private options: MainMenuOptions) {
    this.root = document.createElement("div");
    this.root.className = "menu-screen menu-screen-hero";

    const title = document.createElement("h1");
    title.className = "menu-title menu-logo";
    title.textContent = "Kinema";
    this.root.appendChild(title);

    const playBtn = createMenuButton("Play Level", this.options.onPlayLevel, "play");
    playBtn.classList.add("menu-button-primary");
    const sandboxBtn = createMenuButton("Sandbox", this.options.onSandbox, "levels");
    const createLevelBtn = createMenuButton("Create Level", this.options.onCreateLevel, "create");
    const settingsBtn = createMenuButton("Settings", this.options.onSettings, "settings");
    const helpBtn = createMenuButton("Help", this.options.onHelp, "help");
    const quitBtn = createMenuButton("Quit", this.options.onQuit, "quit");

    this.root.appendChild(playBtn);
    this.root.appendChild(sandboxBtn);
    this.root.appendChild(createLevelBtn);
    this.root.appendChild(settingsBtn);
    this.root.appendChild(helpBtn);
    this.root.appendChild(quitBtn);

    // Version text
    const version = document.createElement("div");
    version.className = "menu-version";
    version.textContent = "v0.1 alpha";
    this.root.appendChild(version);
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
