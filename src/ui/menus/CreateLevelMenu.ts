import { type LevelSaveMeta, LevelSaveStore } from "@level/LevelSaveStore";

interface CreateLevelMenuOptions {
  onNewLevel: () => void;
  onEditLevel: (key: string) => void;
  onPlayLevel: (key: string) => void;
  onBack: () => void;
}

/** Start a new level, or pick one of your saved levels to edit, play or delete. */
export class CreateLevelMenu {
  readonly id = "createLevel";
  readonly root: HTMLDivElement;

  private listContainer: HTMLDivElement;

  constructor(private options: CreateLevelMenuOptions) {
    this.root = document.createElement("div");
    this.root.className = "menu-screen";

    const title = document.createElement("h1");
    title.className = "menu-title";
    title.textContent = "Create Level";
    this.root.appendChild(title);

    const newBtn = document.createElement("button");
    newBtn.className = "menu-button menu-button-primary";
    newBtn.textContent = "New Level";
    newBtn.addEventListener("click", () => this.options.onNewLevel());
    this.root.appendChild(newBtn);

    const header = document.createElement("div");
    header.className = "menu-section-header";
    header.textContent = "Or carry on with one of yours";
    this.root.appendChild(header);

    this.listContainer = document.createElement("div");
    this.listContainer.className = "menu-level-list";
    this.root.appendChild(this.listContainer);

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
      empty.textContent = "No saved levels yet.";
      this.listContainer.appendChild(empty);
      return;
    }

    for (const meta of levels) {
      this.listContainer.appendChild(this.createLevelCard(meta));
    }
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

    const editBtn = document.createElement("button");
    editBtn.className = "menu-button-small";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => this.options.onEditLevel(meta.key));
    actions.appendChild(editBtn);

    const playBtn = document.createElement("button");
    playBtn.className = "menu-button-small";
    playBtn.textContent = "Play";
    playBtn.addEventListener("click", () => this.options.onPlayLevel(meta.key));
    actions.appendChild(playBtn);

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
