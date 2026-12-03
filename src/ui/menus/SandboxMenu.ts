import { SHOWCASE_STATION_INFO, SHOWCASE_STATION_ORDER, type ShowcaseBayKey } from "@level/ShowcaseLayout";

interface SandboxMenuOptions {
  onPlayAll: () => void;
  onSelectStation: (key: ShowcaseBayKey) => void;
  onBack: () => void;
}

/** The sandbox: the whole corridor of feature stations, or one station loaded on its own. */
export class SandboxMenu {
  readonly id = "sandbox";
  readonly root: HTMLDivElement;

  constructor(private options: SandboxMenuOptions) {
    this.root = document.createElement("div");
    this.root.className = "menu-screen";

    const title = document.createElement("h1");
    title.className = "menu-title";
    title.textContent = "Sandbox";
    this.root.appendChild(title);

    const allBtn = document.createElement("button");
    allBtn.className = "menu-button menu-button-primary";
    allBtn.textContent = "Whole Sandbox";
    allBtn.addEventListener("click", () => this.options.onPlayAll());
    this.root.appendChild(allBtn);

    const header = document.createElement("div");
    header.className = "menu-section-header";
    header.textContent = "Or jump to one station";
    this.root.appendChild(header);

    const grid = document.createElement("div");
    grid.className = "menu-station-grid";
    for (const key of SHOWCASE_STATION_ORDER) {
      grid.appendChild(this.createStationCard(key));
    }
    this.root.appendChild(grid);

    const backBtn = document.createElement("button");
    backBtn.className = "menu-button";
    backBtn.textContent = "Back";
    backBtn.addEventListener("click", () => this.options.onBack());
    this.root.appendChild(backBtn);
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

  private createStationCard(key: ShowcaseBayKey): HTMLButtonElement {
    const info = SHOWCASE_STATION_INFO[key];
    const card = document.createElement("button");
    card.className = "menu-station-card";
    card.dataset.station = key;
    const title = document.createElement("span");
    title.className = "menu-station-title";
    title.textContent = info.title;
    const blurb = document.createElement("span");
    blurb.className = "menu-station-blurb";
    blurb.textContent = info.blurb;
    card.append(title, blurb);
    card.addEventListener("click", () => this.options.onSelectStation(key));
    return card;
  }
}
