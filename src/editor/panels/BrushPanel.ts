import type { BrushCategory, BrushDefinition } from "../brushes/Brush";
import { BRUSH_CATEGORIES, brushesIn, getBrushById } from "../brushes/index";
import { EditorPanel } from "./EditorPanel";

export interface BrushPanelCallbacks {
  onBrushSelected: (brushId: string | null) => void;
  /** The pointer is over a brush (or left it): the editor describes it in the hint line. */
  onBrushHovered: (brushId: string | null) => void;
}

/** The piece palette along the bottom: a tab per kind of piece, and that tab's pieces. */
export class BrushPanel extends EditorPanel {
  private buttons = new Map<string, HTMLButtonElement>();
  private tabs = new Map<BrushCategory, HTMLButtonElement>();
  private rows = new Map<BrushCategory, HTMLElement>();
  private activeBrushId: string | null = null;
  private activeCategory: BrushCategory = "build";

  constructor(private callbacks: BrushPanelCallbacks) {
    super("brush-bar", "Pieces");
  }

  build(): void {
    const el = this.container;
    el.className = "ke-brush-bar ke-hidden";

    const tabList = document.createElement("div");
    tabList.className = "ke-brush-tabs";
    tabList.setAttribute("role", "tablist");
    tabList.setAttribute("aria-label", "Kinds of piece");
    el.appendChild(tabList);

    for (const category of BRUSH_CATEGORIES) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "ke-brush-tab";
      tab.dataset.category = category.id;
      tab.setAttribute("role", "tab");
      tab.textContent = category.label;
      tab.addEventListener("click", () => {
        this.showCategory(category.id);
        tab.blur();
      });
      tabList.appendChild(tab);
      this.tabs.set(category.id, tab);

      const row = document.createElement("div");
      row.className = "ke-brush-row";
      row.dataset.category = category.id;
      row.setAttribute("role", "tabpanel");
      row.setAttribute("aria-label", `${category.label} pieces`);
      brushesIn(category.id).forEach((brush, index) => {
        row.appendChild(this.createButton(brush, index));
      });
      el.appendChild(row);
      this.rows.set(category.id, row);
    }
    this.showCategory(this.activeCategory);
  }

  update(): void {
    // No per-frame updates needed — state is driven by setActiveBrush
  }

  setActiveBrush(brushId: string | null): void {
    this.activeBrushId = brushId;
    const brush = brushId ? getBrushById(brushId) : undefined;
    if (brush) this.showCategory(brush.category ?? "build");
    for (const [id, btn] of this.buttons) {
      btn.classList.toggle("ke-brush-active", id === brushId);
      btn.setAttribute("aria-pressed", String(id === brushId));
    }
  }

  /** The piece a number key picks: the nth of the open tab (0-based), if there is one. */
  brushAt(index: number): string | null {
    return brushesIn(this.activeCategory)[index]?.id ?? null;
  }

  private showCategory(category: BrushCategory): void {
    this.activeCategory = category;
    for (const [id, tab] of this.tabs) {
      tab.classList.toggle("ke-brush-tab-active", id === category);
      tab.setAttribute("aria-selected", String(id === category));
    }
    for (const [id, row] of this.rows) row.hidden = id !== category;
  }

  private createButton(brush: BrushDefinition, index: number): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ke-brush-item";
    btn.dataset.brush = brush.id;
    btn.title = brush.hint ?? brush.label;

    if (index < 9) {
      const badge = document.createElement("span");
      badge.className = "ke-brush-badge";
      badge.textContent = String(index + 1);
      btn.appendChild(badge);
    }

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "26");
    svg.setAttribute("height", "26");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.classList.add("ke-brush-icon");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", brush.icon);
    svg.appendChild(path);
    btn.appendChild(svg);

    const label = document.createElement("span");
    label.className = "ke-brush-label";
    label.textContent = brush.label;
    btn.appendChild(label);

    btn.addEventListener("click", () => {
      this.callbacks.onBrushSelected(this.activeBrushId === brush.id ? null : brush.id);
      btn.blur();
    });
    btn.addEventListener("mouseenter", () => this.callbacks.onBrushHovered(brush.id));
    btn.addEventListener("mouseleave", () => this.callbacks.onBrushHovered(null));

    this.buttons.set(brush.id, btn);
    return btn;
  }
}
