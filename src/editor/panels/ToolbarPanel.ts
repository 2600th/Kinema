import { EditorPanel } from "./EditorPanel";

export type TransformMode = "translate" | "rotate" | "scale";

export interface ToolbarCallbacks {
  onSave: () => void;
  onOpen: () => void;
  onExport: () => void;
  onImportGLB: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleSnap: () => void;
  onToggleGrid: () => void;
  onSetMode: (mode: TransformMode) => void;
  onPlay: () => void;
  onHelp: () => void;
  onRename: (name: string) => void;
}

/* ---- SVG icon paths (24×24 viewBox, Lucide-style) ---- */
const ICON_SAVE = "M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8";
const ICON_FOLDER = "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z";
const ICON_EXPORT = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3";
const ICON_MODEL = "M12 2l9 5v10l-9 5-9-5V7zM12 12l9-5M12 12v10M12 12L3 7";
const ICON_UNDO = "M3 10h6M3 10l4-4M3 10l4 4M21 18a7 7 0 0 0-7-7H3";
const ICON_REDO = "M21 10h-6M21 10l-4-4M21 10l-4 4M3 18a7 7 0 0 1 7-7h11";
const ICON_SNAP = "M6 3v8a6 6 0 0 0 12 0V3M6 7h4M14 7h4";
const ICON_GRID = "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18";
const ICON_HELP = "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5M12 18h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z";
const ICON_MOVE = "M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3";
const ICON_ROTATE = "M21 12a9 9 0 1 1-3-6.7M21 3v6h-6";
const ICON_SCALE = "M4 20h7M4 20v-7M4 20l7-7M20 4h-7M20 4v7M20 4l-7 7";
const ICON_PLAY = "M5 3l14 9-14 9V3z";

export class ToolbarPanel extends EditorPanel {
  private modeButtons = new Map<TransformMode, HTMLButtonElement>();
  private snapBtn!: HTMLButtonElement;
  private gridBtn!: HTMLButtonElement;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private nameInput!: HTMLInputElement;
  private unsavedDot!: HTMLSpanElement;

  constructor(private callbacks: ToolbarCallbacks) {
    super("toolbar", "Toolbar");
  }

  build(): void {
    const el = this.container;
    el.className = "ke-toolbar ke-toolbar-main ke-hidden";

    // ── Level: name, save, open, export, import ──
    const fileGroup = this.createGroup();
    const nameWrap = document.createElement("label");
    nameWrap.className = "ke-level-name";
    nameWrap.title = "Level name. Click to rename.";
    this.unsavedDot = document.createElement("span");
    this.unsavedDot.className = "ke-unsaved-dot";
    this.unsavedDot.title = "Unsaved changes";
    this.nameInput = document.createElement("input");
    this.nameInput.type = "text";
    this.nameInput.className = "ke-level-name-input";
    this.nameInput.maxLength = 40;
    this.nameInput.spellcheck = false;
    this.nameInput.setAttribute("aria-label", "Level name");
    this.nameInput.addEventListener("change", () => this.callbacks.onRename(this.nameInput.value));
    this.nameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === "Escape") this.nameInput.blur();
    });
    nameWrap.append(this.unsavedDot, this.nameInput);
    fileGroup.appendChild(nameWrap);
    fileGroup.appendChild(this.createIconBtn(ICON_SAVE, "Save to this browser (Ctrl+S)", this.callbacks.onSave));
    fileGroup.appendChild(this.createIconBtn(ICON_FOLDER, "Open a level (Ctrl+O)", this.callbacks.onOpen));
    fileGroup.appendChild(this.createIconBtn(ICON_EXPORT, "Export as a .json file", this.callbacks.onExport));
    fileGroup.appendChild(this.createIconBtn(ICON_MODEL, "Import a 3D model (.glb)", this.callbacks.onImportGLB));
    fileGroup.appendChild(this.createSep());
    this.undoBtn = this.createIconBtn(ICON_UNDO, "Undo (Ctrl+Z)", this.callbacks.onUndo);
    this.redoBtn = this.createIconBtn(ICON_REDO, "Redo (Ctrl+Y)", this.callbacks.onRedo);
    fileGroup.append(this.undoBtn, this.redoBtn);
    el.appendChild(fileGroup);

    el.appendChild(this.createDivider());

    // ── Play ──
    const playBtn = document.createElement("button");
    playBtn.className = "ke-btn ke-btn-play";
    playBtn.title = "Play the level (F1)";
    const playSvg = this.svgIcon(ICON_PLAY, 14);
    playSvg.setAttribute("fill", "currentColor");
    playSvg.setAttribute("stroke", "none");
    const playLabel = document.createElement("span");
    playLabel.textContent = "Play";
    playBtn.append(playSvg, playLabel);
    playBtn.addEventListener("click", this.callbacks.onPlay);
    el.appendChild(playBtn);

    el.appendChild(this.createDivider());

    // ── Gizmo mode, snap, grid, help ──
    const toolGroup = this.createGroup();
    const modes: { icon: string; mode: TransformMode; title: string }[] = [
      { icon: ICON_MOVE, mode: "translate", title: "Move (W)" },
      { icon: ICON_ROTATE, mode: "rotate", title: "Rotate (E)" },
      { icon: ICON_SCALE, mode: "scale", title: "Scale (R)" },
    ];
    for (const { icon, mode, title } of modes) {
      const btn = this.createIconBtn(icon, title, () => this.callbacks.onSetMode(mode));
      btn.dataset.mode = mode;
      this.modeButtons.set(mode, btn);
      toolGroup.appendChild(btn);
    }
    toolGroup.appendChild(this.createSep());
    this.snapBtn = this.createIconBtn(ICON_SNAP, "Snap to grid (X)", this.callbacks.onToggleSnap);
    this.gridBtn = this.createIconBtn(ICON_GRID, "Show grid (G)", this.callbacks.onToggleGrid);
    toolGroup.append(this.snapBtn, this.gridBtn);
    toolGroup.appendChild(this.createSep());
    toolGroup.appendChild(this.createIconBtn(ICON_HELP, "Controls and shortcuts (?)", this.callbacks.onHelp));
    el.appendChild(toolGroup);

    this.setActiveMode("translate");
  }

  update(): void {
    // No per-frame updates needed — state is driven by setters
  }

  setActiveMode(mode: string): void {
    for (const [m, btn] of this.modeButtons) {
      btn.classList.toggle("ke-btn-active", m === mode);
      btn.setAttribute("aria-pressed", String(m === mode));
    }
  }

  setSnapActive(active: boolean): void {
    this.snapBtn.classList.toggle("ke-btn-active", active);
    this.snapBtn.setAttribute("aria-pressed", String(active));
  }

  setGridActive(active: boolean): void {
    this.gridBtn.classList.toggle("ke-btn-active", active);
    this.gridBtn.setAttribute("aria-pressed", String(active));
  }

  setHistoryState(canUndo: boolean, canRedo: boolean): void {
    this.undoBtn.disabled = !canUndo;
    this.redoBtn.disabled = !canRedo;
  }

  setLevelName(name: string, unsaved: boolean): void {
    if (document.activeElement !== this.nameInput) this.nameInput.value = name;
    this.unsavedDot.classList.toggle("is-on", unsaved);
  }

  // ── Private helpers ──

  private createGroup(): HTMLDivElement {
    const group = document.createElement("div");
    group.className = "ke-toolbar-group";
    return group;
  }

  private createIconBtn(iconPath: string, title: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.className = "ke-btn ke-btn-icon";
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.appendChild(this.svgIcon(iconPath, 16));
    btn.addEventListener("click", onClick);
    return btn;
  }

  private createDivider(): HTMLDivElement {
    const div = document.createElement("div");
    div.className = "ke-toolbar-divider";
    return div;
  }

  private createSep(): HTMLDivElement {
    const div = document.createElement("div");
    div.className = "ke-toolbar-sep";
    return div;
  }

  private svgIcon(pathD: string, size: number): SVGSVGElement {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pathD);
    svg.appendChild(path);
    return svg;
  }
}
