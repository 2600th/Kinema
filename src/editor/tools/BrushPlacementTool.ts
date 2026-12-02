import * as THREE from "three";
import { type BrushDefinition, createBrushObject, defaultBrushParams } from "../brushes/Brush";
import { getBrushById } from "../brushes/index";
import type { EditorTool, EditorToolContext } from "./EditorTool";
import { disposePreview, makePreview, resolvePlacementPoint } from "./placement";

/**
 * Brush placement tool: a see-through preview of the piece follows the pointer over the
 * surfaces of the level, and a click places it there. Shift+click keeps the brush for more.
 */
export class BrushPlacementTool implements EditorTool {
  readonly id = "brush-placement";

  private activeBrush: BrushDefinition | null = null;
  private preview: THREE.Object3D | null = null;
  /** Distance from the piece's origin down to its base, and half its width, for placement. */
  private bottomOffset = 0;
  private halfFootprint = 0.5;
  /** Quarter turns applied with R; kept between pieces so a run of stairs all face one way. */
  private rotationY = 0;
  private placing = false;
  private readonly point = new THREE.Vector3();

  /** Callback fired when the tool returns to idle so EditorManager can switch tools. */
  private readonly onFinished: () => void;
  /** Callback to keep the BrushPanel highlight in sync. */
  private readonly onBrushChanged: (brushId: string | null) => void;

  constructor(opts: { onFinished: () => void; onBrushChanged: (brushId: string | null) => void }) {
    this.onFinished = opts.onFinished;
    this.onBrushChanged = opts.onBrushChanged;
  }

  /* ---- Lifecycle ---- */

  deactivate(ctx: EditorToolContext): void {
    this.clearPreview(ctx);
    this.activeBrush = null;
  }

  /* ---- Public helpers called by EditorManager ---- */

  startBrush(ctx: EditorToolContext, brushId: string): void {
    this.clearPreview(ctx);
    const brush = getBrushById(brushId);
    if (!brush) return;
    if (brush.id !== this.activeBrush?.id) this.rotationY = 0;
    this.activeBrush = brush;

    const preview = createBrushObject(brush);
    makePreview(preview);
    const bounds = new THREE.Box3().setFromObject(preview);
    const size = bounds.getSize(new THREE.Vector3());
    this.bottomOffset = -bounds.min.y;
    this.halfFootprint = Math.max(size.x, size.z) / 2;
    preview.rotation.y = this.rotationY;
    preview.visible = false;
    ctx.scene.add(preview);
    this.preview = preview;
    this.onBrushChanged(brushId);
  }

  getActiveBrushId(): string | null {
    return this.activeBrush?.id ?? null;
  }

  /* ---- Tool interface ---- */

  onPointerDown(ctx: EditorToolContext, e: MouseEvent): boolean {
    if (e.button !== 0 || !this.activeBrush || !this.preview) return false;
    this.updatePreview(ctx);
    if (this.preview.visible) void this.place(ctx, e.shiftKey);
    return true;
  }

  update(ctx: EditorToolContext, _dt: number): void {
    this.updatePreview(ctx);
  }

  onKeyDown(ctx: EditorToolContext, e: KeyboardEvent): boolean {
    if (!this.activeBrush) return false;
    if (e.code === "Escape") {
      this.finish(ctx);
      return true;
    }
    if (e.code === "KeyR") {
      this.rotationY = (this.rotationY + Math.PI / 2) % (Math.PI * 2);
      if (this.preview) this.preview.rotation.y = this.rotationY;
      return true;
    }
    return false;
  }

  /* ---- Internals ---- */

  private updatePreview(ctx: EditorToolContext): void {
    if (!this.preview || !this.activeBrush) return;
    const found = resolvePlacementPoint(ctx, this.halfFootprint, this.point);
    this.preview.visible = found;
    if (!found) return;
    this.point.y += this.bottomOffset + (this.activeBrush.placementLift ?? 0);
    this.preview.position.copy(this.point);
  }

  private async place(ctx: EditorToolContext, keepBrush: boolean): Promise<void> {
    const brush = this.activeBrush;
    if (!brush || !this.preview || this.placing) return;
    this.placing = true;
    const position = this.preview.position;
    const params = defaultBrushParams(brush);
    // "Coin 4" after "Coin 3", whatever the pieces already in the level are called.
    const numbered = new RegExp(`^${brush.label} (\\d+)$`);
    const highest = ctx.editorObjects.reduce((max, obj) => Math.max(max, Number(numbered.exec(obj.name)?.[1] ?? 0)), 0);
    try {
      await ctx.placeObject({
        name: `${brush.label} ${highest + 1}`,
        source: { type: "brush", brush: brush.id },
        transform: {
          position: [position.x, position.y, position.z],
          rotation: [0, this.rotationY, 0],
          scale: [1, 1, 1],
        },
        physics: { type: brush.physics ?? "static" },
        visible: true,
        locked: false,
        spawnTag: brush.id === "spawn" ? "player" : undefined,
        brushParams: {
          width: params.current.x - params.anchor.x || 1,
          height: params.height ?? 1,
          depth: params.current.z - params.anchor.z || 1,
        },
      });
    } finally {
      this.placing = false;
    }
    if (keepBrush && this.activeBrush === brush) {
      // Placing selected the new piece; a held Shift means "another one", so go on brushing.
      ctx.setSelection(null);
      return;
    }
    this.finish(ctx);
  }

  private finish(ctx: EditorToolContext): void {
    this.clearPreview(ctx);
    this.activeBrush = null;
    this.onBrushChanged(null);
    this.onFinished();
  }

  private clearPreview(ctx: EditorToolContext): void {
    if (!this.preview) return;
    ctx.scene.remove(this.preview);
    disposePreview(this.preview, true);
    this.preview = null;
  }
}
