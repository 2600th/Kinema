import type { BrushDefinition } from "../brushes/Brush";
import { BRUSH_REGISTRY } from "../brushes/index";
import { EditorPanel } from "./EditorPanel";

export interface BrushPanelCallbacks {
  onBrushSelected: (brushId: string | null) => void;
  /** The pointer is over a brush (or left it): the editor describes it in the hint line. */
  onBrushHovered: (brushId: string | null) => void;
}

const GROUPS: { category: NonNullable<BrushDefinition["category"]>; label: string }[] = [
  { category: "build", label: "Build" },
  { category: "play", label: "Play" },
];

/** The piece palette along the bottom: build pieces, then gameplay pieces. */
export class BrushPanel extends EditorPanel {
  private buttons = new Map<string, HTMLButtonElement>();
  private activeBrushId: string | null = null;

  constructor(private callbacks: BrushPanelCallbacks) {
    super("brush-bar", "Pieces");
  }

  build(): void {
    const el = this.container;
    el.className = "ke-brush-bar ke-hidden";

    for (const group of GROUPS) {
      const section = document.createElement("div");
      section.className = "ke-brush-group";
      const title = document.createElement("span");
      title.className = "ke-brush-group-label";
      title.textContent = group.label;
      section.appendChild(title);
      const row = document.createElement("div");
      row.className = "ke-brush-row";
      for (const brush of BRUSH_REGISTRY) {
        if ((brush.category ?? "build") === group.category) row.appendChild(this.createButton(brush));
      }
      section.appendChild(row);
      el.appendChild(section);
    }
  }

  update(): void {
    // No per-frame updates needed — state is driven by setActiveBrush
  }

  setActiveBrush(brushId: string | null): void {
    this.activeBrushId = brushId;
    for (const [id, btn] of this.buttons) {
      btn.classList.toggle("ke-brush-active", id === brushId);
      btn.setAttribute("aria-pressed", String(id === brushId));
    }
  }

  private createButton(brush: BrushDefinition): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ke-brush-item";
    btn.dataset.brush = brush.id;
    btn.title = brush.hint ?? brush.label;

    if (brush.shortcut) {
      const badge = document.createElement("span");
      badge.className = "ke-brush-badge";
      badge.textContent = brush.shortcut;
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
