import type { LevelManager } from "@level/LevelManager";
import * as THREE from "three";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import type { EditorTool, EditorToolContext } from "./EditorTool";
import { disposePreview, makePreview, resolvePlacementPoint } from "./placement";

/**
 * GLB import + placement tool: loads a model file, shows a see-through preview that follows
 * the pointer over the level, and places it on a click.
 */
export class GLBPlacementTool implements EditorTool {
  readonly id = "glb-placement";

  private preview: THREE.Object3D | null = null;
  private assetPath: string | null = null;
  private assetName = "Model";
  private bottomOffset = 0;
  private halfFootprint = 0.5;
  private readonly point = new THREE.Vector3();

  private readonly levelManager: LevelManager;
  private readonly onFinished: () => void;

  constructor(opts: { levelManager: LevelManager; onFinished: () => void }) {
    this.levelManager = opts.levelManager;
    this.onFinished = opts.onFinished;
  }

  /* ---- Lifecycle ---- */

  deactivate(ctx: EditorToolContext): void {
    this.clearPreview(ctx);
  }

  /* ---- Public helpers called by EditorManager ---- */

  isPlacing(): boolean {
    return this.preview !== null;
  }

  /** Open a file picker and start placement of the selected GLB. */
  openFilePicker(ctx: EditorToolContext): void {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".glb,.gltf";
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (file) void this.importFile(ctx, file);
      else this.onFinished();
    });
    input.addEventListener("cancel", () => this.onFinished());
    input.click();
  }

  /** Import a GLB file (from file picker or drag-and-drop). */
  async importFile(ctx: EditorToolContext, file: File): Promise<void> {
    const objectUrl = URL.createObjectURL(file);
    try {
      const gltf = await this.levelManager.getAssetLoader().load(objectUrl);
      // Saved levels refer to the model by this path; registering the loaded model under it
      // lets the level use it for the rest of the session.
      const assetPath = `/assets/models/${file.name}`;
      this.levelManager.getAssetLoader().put(assetPath, gltf);

      this.clearPreview(ctx);
      const preview = skeletonClone(gltf.scene);
      makePreview(preview);
      const bounds = new THREE.Box3().setFromObject(preview);
      const size = bounds.getSize(new THREE.Vector3());
      this.bottomOffset = -bounds.min.y;
      this.halfFootprint = Math.max(size.x, size.z) / 2;
      preview.visible = false;
      ctx.scene.add(preview);
      this.preview = preview;
      this.assetPath = assetPath;
      this.assetName = file.name.replace(/\.(glb|gltf)$/i, "");
      ctx.notify(
        `${file.name} is loaded for this session. Copy it to public/assets/models/ so a saved level can find it again.`,
      );
    } catch (err) {
      console.error("[Editor] Failed to import GLB:", err);
      ctx.notify(`${file.name} could not be read as a model.`);
      this.onFinished();
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  /* ---- Tool interface ---- */

  onPointerDown(ctx: EditorToolContext, e: MouseEvent): boolean {
    if (e.button !== 0 || !this.preview) return false;
    this.updatePreview(ctx);
    if (this.preview.visible) void this.place(ctx);
    return true;
  }

  update(ctx: EditorToolContext, _dt: number): void {
    this.updatePreview(ctx);
  }

  onKeyDown(ctx: EditorToolContext, e: KeyboardEvent): boolean {
    if (e.code !== "Escape" || !this.preview) return false;
    this.clearPreview(ctx);
    this.onFinished();
    return true;
  }

  /* ---- Internals ---- */

  private updatePreview(ctx: EditorToolContext): void {
    if (!this.preview) return;
    const found = resolvePlacementPoint(ctx, this.halfFootprint, this.point);
    this.preview.visible = found;
    if (!found) return;
    this.point.y += this.bottomOffset;
    this.preview.position.copy(this.point);
  }

  private async place(ctx: EditorToolContext): Promise<void> {
    if (!this.preview || !this.assetPath) return;
    const position = this.preview.position.clone();
    const asset = this.assetPath;
    const name = this.assetName;
    this.clearPreview(ctx);
    await ctx.placeObject({
      name,
      source: { type: "glb", asset },
      transform: { position: [position.x, position.y, position.z], rotation: [0, 0, 0], scale: [1, 1, 1] },
      physics: { type: "static" },
      visible: true,
      locked: false,
    });
    this.onFinished();
  }

  private clearPreview(ctx: EditorToolContext): void {
    if (this.preview) {
      ctx.scene.remove(this.preview);
      // The preview shares its geometry with the cached model, so only its materials go.
      disposePreview(this.preview, false);
    }
    this.preview = null;
    this.assetPath = null;
  }
}
