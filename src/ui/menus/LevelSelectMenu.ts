import { type LevelSaveMeta, LevelSaveStore } from "@level/LevelSaveStore";
import {
  SHOWCASE_COURSE_KEY,
  SHOWCASE_STATION_INFO,
  SHOWCASE_STATION_ORDER,
  type ShowcaseStationKey,
} from "@level/ShowcaseLayout";

interface LevelSelectOptions {
  onSelectLevel: (key: string) => void;
  onEditLevel: (key: string) => void;
  onSelectStation: (key: ShowcaseStationKey) => void;
  onPlayProcedural: () => void;
  onBack: () => void;
}

export class LevelSelectMenu {
  readonly id = "levelSelect";
  readonly root: HTMLDivElement;

  private listContainer: HTMLDivElement;
  private options: LevelSelectOptions;

  constructor(options: LevelSelectOptions) {
    this.options = options;
    this.root = document.createElement("div");
    this.root.className = "menu-screen";

    // Title
    const title = document.createElement("h1");
    title.className = "menu-title";
    title.textContent = "Level Select";
    this.root.appendChild(title);

    // The whole showcase corridor (always first, primary style)
    const proceduralBtn = document.createElement("button");
    proceduralBtn.className = "menu-button menu-button-primary";
    proceduralBtn.textContent = "Full Showcase";
    proceduralBtn.addEventListener("click", () => this.options.onPlayProcedural());
    this.root.appendChild(proceduralBtn);

    // The designed course: every mechanic strung into one level with a start and a summit.
    this.root.appendChild(this.createSectionHeader("Adventure"));
    const courseGrid = document.createElement("div");
    courseGrid.className = "menu-station-grid";
    courseGrid.appendChild(this.createStationCard(SHOWCASE_COURSE_KEY));
    this.root.appendChild(courseGrid);

    // One card per showcase station, loaded on its own for a quick look
    this.root.appendChild(this.createSectionHeader("Feature demos"));
    const stationGrid = document.createElement("div");
    stationGrid.className = "menu-station-grid";
    for (const key of SHOWCASE_STATION_ORDER) {
      stationGrid.appendChild(this.createStationCard(key));
    }
    this.root.appendChild(stationGrid);

    // Scrollable level list
    this.root.appendChild(this.createSectionHeader("Your levels"));
    this.listContainer = document.createElement("div");
    this.listContainer.className = "menu-level-list";
    this.root.appendChild(this.listContainer);

    // Back button
    const backBtn = document.createElement("button");
    backBtn.className = "menu-button";
    backBtn.textContent = "Back";
    backBtn.addEventListener("click", () => this.options.onBack());
    this.root.appendChild(backBtn);
  }

  show(): void {
    this.root.classList.add("active");
    this.refreshList();
  }

  hide(): void {
    this.root.classList.remove("active");
  }

  dispose(): void {
    this.root.remove();
  }

  private refreshList(): void {
    this.listContainer.innerHTML = "";
    const levels = LevelSaveStore.list();

    if (levels.length === 0) {
      const empty = document.createElement("div");
      empty.className = "menu-level-empty";
      empty.textContent = "No saved levels yet. Choose Create Level from the main menu to make one.";
      this.listContainer.appendChild(empty);
      return;
    }

    for (const meta of levels) {
      this.listContainer.appendChild(this.createLevelCard(meta));
    }
  }

  private createSectionHeader(text: string): HTMLDivElement {
    const header = document.createElement("div");
    header.className = "menu-section-header";
    header.textContent = text;
    return header;
  }

  private createStationCard(key: ShowcaseStationKey): HTMLButtonElement {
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

  private createLevelCard(meta: LevelSaveMeta): HTMLDivElement {
    const card = document.createElement("div");
    card.className = "menu-level-card";

    // Info column
    const info = document.createElement("div");
    info.className = "menu-level-info";

    const name = document.createElement("div");
    name.className = "menu-level-name";
    name.textContent = meta.name;
    info.appendChild(name);

    const details = document.createElement("div");
    details.className = "menu-level-details";
    const date = new Date(meta.modified).toLocaleDateString();
    details.textContent = `${meta.objectCount} objects \u00b7 ${date}`;
    info.appendChild(details);

    card.appendChild(info);

    // Actions column
    const actions = document.createElement("div");
    actions.className = "menu-level-actions";

    const playBtn = document.createElement("button");
    playBtn.className = "menu-button-small";
    playBtn.textContent = "Play";
    playBtn.addEventListener("click", () => this.options.onSelectLevel(meta.key));
    actions.appendChild(playBtn);

    const editBtn = document.createElement("button");
    editBtn.className = "menu-button-small";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => this.options.onEditLevel(meta.key));
    actions.appendChild(editBtn);

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "menu-button-small menu-button-danger";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => {
      if (deleteBtn.textContent === "Delete") {
        deleteBtn.textContent = "Confirm?";
        const timer = setTimeout(() => {
          deleteBtn.textContent = "Delete";
        }, 3000);
        deleteBtn.dataset.timer = timer.toString();
      } else {
        clearTimeout(parseInt(deleteBtn.dataset.timer || "0", 10));
        LevelSaveStore.delete(meta.key);
        this.refreshList();
      }
    });
    actions.appendChild(deleteBtn);

    card.appendChild(actions);
    return card;
  }
}
