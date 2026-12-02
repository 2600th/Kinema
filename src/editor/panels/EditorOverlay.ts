import type { LevelSaveMeta } from "@level/LevelSaveStore";

export type NoticeTone = "info" | "success" | "warning";

export interface LevelBrowserOptions {
  levels: LevelSaveMeta[];
  /** Name of the level being edited when it has unsaved changes, else null. */
  unsavedName: string | null;
  onOpen: (key: string) => void;
  onImportFile: () => void;
  /** Start over on the starter scene, or on bare ground. */
  onNew: (kind: "starter" | "empty") => void;
}

const NOTICE_MS = 4200;

/** [keys, what they do]; a null entry starts a new section with that heading. */
const HELP: (readonly [string, string] | string)[] = [
  "Look around",
  ["Right mouse + drag", "Look"],
  ["Right mouse + W A S D", "Fly (E up, Q down, Shift faster)"],
  ["Arrow keys", "Move without the mouse"],
  ["Scroll", "Move in and out"],
  ["Middle mouse + drag", "Slide the view"],
  ["F", "Focus on the selected piece"],
  "Build",
  ["The bar below", "Pick a kind of piece, then a piece"],
  ["1 to 9", "Pick a piece from the open tab"],
  ["Click", "Place it on the surface under the cursor"],
  ["Shift + click", "Place and keep the piece for another"],
  ["R while placing", "Turn the piece a quarter"],
  ["Esc", "Stop placing, or clear the selection"],
  "Edit",
  ["Click a piece", "Select it"],
  ["W  E  R", "Move, rotate, scale"],
  ["X", "Snap to the grid on or off"],
  ["G", "Show or hide the grid"],
  ["Ctrl + D", "Duplicate"],
  ["Delete", "Remove"],
  ["Ctrl + Z  /  Ctrl + Y", "Undo, redo"],
  "Level",
  ["F1", "Play the level, and come back to the editor"],
  ["Ctrl + S", "Save to this browser"],
  ["Ctrl + O", "Open a saved level or a file"],
  ["?", "This list"],
];

/**
 * The editor's light-touch guidance layer: a hint line under the toolbar, short notices, the
 * controls sheet and the level browser. It is built once and shown with the other panels.
 */
export class EditorOverlay {
  private root = document.createElement("div");
  private hint = document.createElement("div");
  private notices = document.createElement("div");
  private dialogLayer = document.createElement("div");
  private dialog: HTMLElement | null = null;
  private dialogKind: "help" | "levels" | null = null;

  build(): void {
    this.root.className = "ke-overlay ke-hidden";
    this.hint.className = "ke-hint";
    this.hint.setAttribute("role", "status");
    this.notices.className = "ke-notices";
    this.notices.setAttribute("aria-live", "polite");
    this.dialogLayer.className = "ke-dialog-layer ke-hidden";
    this.dialogLayer.addEventListener("mousedown", (e) => {
      if (e.target === this.dialogLayer) this.closeDialogs();
    });
    this.root.append(this.hint, this.notices, this.dialogLayer);
  }

  getElement(): HTMLElement {
    return this.root;
  }

  show(): void {
    this.root.classList.remove("ke-hidden");
  }

  hide(): void {
    this.root.classList.add("ke-hidden");
  }

  dispose(): void {
    this.root.remove();
  }

  setHint(text: string): void {
    this.hint.textContent = text;
  }

  /** A short message that fades on its own. */
  notify(text: string, tone: NoticeTone = "info"): void {
    const notice = document.createElement("div");
    notice.className = `ke-notice ke-notice-${tone}`;
    notice.textContent = text;
    this.notices.appendChild(notice);
    while (this.notices.childElementCount > 3) this.notices.firstElementChild?.remove();
    window.setTimeout(() => {
      notice.classList.add("is-leaving");
      window.setTimeout(() => notice.remove(), 260);
    }, NOTICE_MS);
  }

  /** Close whatever dialog is open. Returns true if one was. */
  closeDialogs(): boolean {
    if (!this.dialog) return false;
    this.dialog.remove();
    this.dialog = null;
    this.dialogKind = null;
    this.dialogLayer.classList.add("ke-hidden");
    return true;
  }

  toggleHelp(): void {
    const wasHelp = this.dialogKind === "help";
    this.closeDialogs();
    if (wasHelp) return;

    const dialog = this.openDialog("help", "Editor controls");
    const columns = document.createElement("div");
    columns.className = "ke-help-columns";
    let section: HTMLElement | null = null;
    for (const entry of HELP) {
      if (typeof entry === "string") {
        section = document.createElement("section");
        section.className = "ke-help-section";
        const heading = document.createElement("h3");
        heading.textContent = entry;
        section.appendChild(heading);
        columns.appendChild(section);
        continue;
      }
      const row = document.createElement("div");
      row.className = "ke-help-row";
      const keys = document.createElement("kbd");
      keys.className = "ke-kbd";
      keys.textContent = entry[0];
      const text = document.createElement("span");
      text.textContent = entry[1];
      row.append(keys, text);
      section?.appendChild(row);
    }
    dialog.appendChild(columns);
    const tip = document.createElement("p");
    tip.className = "ke-dialog-note";
    tip.textContent =
      "Coins, checkpoints, the goal, spikes and creatures are placed as markers. Press Play and the game puts the real thing on each one.";
    dialog.appendChild(tip);
  }

  openLevelBrowser(options: LevelBrowserOptions): void {
    this.closeDialogs();
    const dialog = this.openDialog("levels", "Levels");

    if (options.unsavedName) {
      const warning = document.createElement("p");
      warning.className = "ke-dialog-note ke-dialog-warning";
      warning.textContent = `"${options.unsavedName}" has unsaved changes. Opening or starting another level discards them.`;
      dialog.appendChild(warning);
    }

    const heading = (text: string): void => {
      const title = document.createElement("h3");
      title.className = "ke-dialog-section";
      title.textContent = text;
      dialog.appendChild(title);
    };

    heading("Start a new level");
    const starts = document.createElement("div");
    starts.className = "ke-level-new";
    const newLevels = [
      ["starter", "Starter scene", "A small course that plays from start to goal, with one of each kind of piece."],
      ["empty", "Empty ground", "Just the ground and a place to start."],
    ] as const;
    for (const [kind, title, about] of newLevels) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "ke-level-new-card";
      card.dataset.new = kind;
      const name = document.createElement("span");
      name.className = "ke-level-row-name";
      name.textContent = title;
      const details = document.createElement("span");
      details.className = "ke-level-row-details";
      details.textContent = about;
      card.append(name, details);
      card.addEventListener("click", () => options.onNew(kind));
      starts.appendChild(card);
    }
    dialog.appendChild(starts);

    heading("Saved in this browser");

    const list = document.createElement("div");
    list.className = "ke-level-list";
    if (options.levels.length === 0) {
      const empty = document.createElement("p");
      empty.className = "ke-dialog-note";
      empty.textContent = "No levels saved in this browser yet. Save one with Ctrl+S, or import a .json file.";
      list.appendChild(empty);
    }
    for (const level of options.levels) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "ke-level-row";
      const name = document.createElement("span");
      name.className = "ke-level-row-name";
      name.textContent = level.name;
      const details = document.createElement("span");
      details.className = "ke-level-row-details";
      const pieces = level.objectCount === 1 ? "1 piece" : `${level.objectCount} pieces`;
      details.textContent = `${pieces} · ${new Date(level.modified).toLocaleDateString()}`;
      row.append(name, details);
      row.addEventListener("click", () => options.onOpen(level.key));
      list.appendChild(row);
    }
    dialog.appendChild(list);

    heading("From a file");
    const importButton = document.createElement("button");
    importButton.type = "button";
    importButton.className = "ke-btn ke-btn-wide";
    importButton.textContent = "Import a .json file…";
    importButton.addEventListener("click", () => options.onImportFile());
    dialog.appendChild(importButton);
  }

  private openDialog(kind: "help" | "levels", title: string): HTMLElement {
    const dialog = document.createElement("div");
    dialog.className = `ke-panel ke-dialog ke-dialog-${kind}`;
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-label", title);
    const header = document.createElement("div");
    header.className = "ke-dialog-header";
    const heading = document.createElement("h2");
    heading.textContent = title;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "ke-btn ke-btn-icon";
    close.title = "Close (Esc)";
    close.setAttribute("aria-label", "Close");
    close.textContent = "✕";
    close.addEventListener("click", () => this.closeDialogs());
    header.append(heading, close);
    dialog.appendChild(header);
    this.dialogLayer.appendChild(dialog);
    this.dialogLayer.classList.remove("ke-hidden");
    this.dialog = dialog;
    this.dialogKind = kind;
    return dialog;
  }
}
