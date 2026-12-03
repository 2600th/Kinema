import type { PlayerController } from "@character/PlayerController";
import type { EventBus } from "@core/EventBus";
import type { GameLoop } from "@core/GameLoop";
import RAPIER from "@dimforge/rapier3d";
import { exitPointerLockIfSupported } from "@input/pointerLock";
import type { InteractionManager } from "@interaction/InteractionManager";
import { syncBodyToObject } from "@level/customLevelObjects";
import type { EditorEntryData, LevelManager } from "@level/LevelManager";
import { LevelSaveStore } from "@level/LevelSaveStore";
import type { PhysicsWorld } from "@physics/PhysicsWorld";
import type { RendererManager } from "@renderer/RendererManager";
import * as THREE from "three";
import { getBrushById } from "./brushes/index";
import { CommandHistory } from "./CommandHistory";
import { EditorDocument } from "./EditorDocument";
import type { EditorObject } from "./EditorObject";
import { FreeCamera } from "./FreeCamera";
import { type LevelData, LevelSerializer, type SerializedObject } from "./LevelSerializer";
import { BrushPanel } from "./panels/BrushPanel";
import { EditorOverlay } from "./panels/EditorOverlay";
import { HierarchyPanel } from "./panels/HierarchyPanel";
import { InspectorPanel } from "./panels/InspectorPanel";
import { ToolbarPanel } from "./panels/ToolbarPanel";
import { SnapGrid } from "./SnapGrid";
import { createEmptyLevel, createStarterLevel } from "./starterLevel";
import { TransformGizmo } from "./TransformGizmo";
import { BrushPlacementTool } from "./tools/BrushPlacementTool";
import type { EditorTool, EditorToolContext, NewObjectEntry } from "./tools/EditorTool";
import { GLBPlacementTool } from "./tools/GLBPlacementTool";
import { SelectionTool } from "./tools/SelectionTool";

/** What the editor needs from the game to switch between editing and playing a level. */
export interface EditorHost {
  /** Start the game on the level as it stands: spawn the hero and run the gameplay systems. */
  beginPlay(): void;
  /** Stop the gameplay systems; the editor is taking over. */
  endPlay(): void;
}

type TransformMode = "translate" | "rotate" | "scale";
type TransformState = { position: THREE.Vector3; rotation: THREE.Euler; scale: THREE.Vector3 };
type MaterialState = NonNullable<EditorObject["material"]>;

const UNTITLED = "Untitled";
const HELP_SEEN_KEY = "kinema_editor_help_seen";
/** Smallest scale a piece can be given: keeps colliders and matrices well formed. */
const MIN_SCALE = 0.01;

const _scale = new THREE.Vector3();

const isMac = (): boolean => navigator.platform.toUpperCase().includes("MAC");

/**
 * The level editor. It edits custom levels only (the ones LevelManager loaded from editor
 * data): LevelManager owns every object, and the editor's document is a view over them, so
 * what you build is exactly what is played and saved.
 *
 * Leaving the editor (F1 or Play) starts the game on the level; coming back stops it and puts
 * anything the game moved back where it was.
 */
export class EditorManager {
  private active = false;
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private selectionHelper: THREE.BoxHelper | null = null;
  private dragStartTransform: TransformState | null = null;
  private currentTransformMode: TransformMode = "translate";

  /* ---- Data model ---- */
  private document: EditorDocument;
  /** The level changed under the editor: rebuild the document the next time it opens. */
  private documentStale = true;
  private levelName = UNTITLED;
  /** `created` stamp of the level being edited, to tell it from another level of the same name. */
  private levelCreated: string | null = null;
  /** Name this level is stored under in the browser, or null if it has never been saved. */
  private savedName: string | null = null;
  private dirty = false;
  /** World scale each collider was last built at, to know when a scale edit needs a rebuild. */
  private colliderScales = new WeakMap<THREE.Object3D, THREE.Vector3>();

  /* ---- Play state ---- */
  private playBar: HTMLElement | null = null;
  private cameraPose: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null = null;

  /* ---- Subsystems ---- */
  private gizmo: TransformGizmo;
  private grid: SnapGrid;
  private gridWasVisible = true;
  private freeCamera: FreeCamera;
  private history = new CommandHistory();

  /* ---- Tools ---- */
  private tools = new Map<string, EditorTool>();
  private activeTool: EditorTool;
  private selectionTool: SelectionTool;
  private brushPlacementTool: BrushPlacementTool;
  private glbPlacementTool: GLBPlacementTool;

  /* ---- Panels ---- */
  private toolbarPanel: ToolbarPanel;
  private brushPanel: BrushPanel;
  private hierarchyPanel: HierarchyPanel;
  private inspectorPanel: InspectorPanel;
  private overlay: EditorOverlay;
  private panels: { build(): void; show(): void; hide(): void; getElement(): HTMLElement; dispose(): void }[];
  private unsubs: (() => void)[] = [];

  constructor(
    private renderer: RendererManager,
    private physicsWorld: PhysicsWorld,
    private eventBus: EventBus,
    private gameLoop: GameLoop,
    private levelManager: LevelManager,
    private player: PlayerController,
    private interactionManager: InteractionManager,
    private host: EditorHost,
  ) {
    this.injectStyles();

    this.document = new EditorDocument(this.renderer.scene);
    this.freeCamera = new FreeCamera(this.renderer.camera, this.renderer.canvas);
    this.grid = new SnapGrid(this.renderer.scene);

    /* ---- Panels ---- */
    this.toolbarPanel = new ToolbarPanel({
      onSave: () => this.saveLevel(),
      onOpen: () => this.openLevelBrowser(),
      onExport: () => this.exportLevel(),
      onImportGLB: () => this.onImportGLB(),
      onUndo: () => this.undo(),
      onRedo: () => this.redo(),
      onToggleSnap: () => this.toggleSnap(),
      onToggleGrid: () => this.toggleGrid(),
      onSetMode: (mode) => this.setTransformMode(mode),
      onPlay: () => this.toggle(),
      onHelp: () => this.overlay.toggleHelp(),
      onRename: (name) => this.renameLevel(name),
    });

    this.brushPanel = new BrushPanel({
      onBrushSelected: (brushId) => this.onBrushSelected(brushId),
      onBrushHovered: (brushId) => this.refreshHint(brushId),
    });

    this.hierarchyPanel = new HierarchyPanel({
      onSelect: (id) => this.selectById(id),
      onDelete: (id) => this.deleteById(id),
      onDuplicate: (id) => void this.duplicateById(id),
      onRename: (id, name) => this.renameObject(id, name),
      onToggleVisible: (id) => {
        const obj = this.document.findById(id);
        if (!obj) return;
        this.document.toggleVisibleById(id);
        this.entryData(obj).visible = obj.visible ?? true;
        if (this.document.selected === obj && !obj.visible) this.setSelection(null);
        this.markDirty();
        this.syncHierarchy();
      },
      onToggleLock: (id) => {
        const obj = this.document.findById(id);
        if (!obj) return;
        const wasSelected = this.document.selected === obj;
        this.document.toggleLockById(id);
        this.entryData(obj).locked = obj.locked ?? false;
        // toggleLockById drops a locked object from the selection; follow it in the UI.
        if (wasSelected && !this.document.selected) this.setSelection(null);
        this.markDirty();
        this.syncHierarchy();
      },
      onReparent: (childId, newParentId) => {
        this.document.reparentById(childId, newParentId);
        this.markDirty();
        this.syncHierarchy();
      },
      onGroup: (ids) => {
        const group = this.document.groupObjects(ids);
        if (!group) return;
        this.entryData(group);
        this.levelManager.addLevelObject(group.mesh);
        this.markDirty();
        this.syncHierarchy();
        this.setSelection(group);
      },
      onUngroup: (groupId) => {
        const group = this.document.findById(groupId);
        if (!group || !this.document.ungroupObject(groupId)) return;
        this.levelManager.removeLevelObject(group.mesh);
        if (this.document.selected === null) this.setSelection(null);
        this.markDirty();
        this.syncHierarchy();
      },
    });

    this.inspectorPanel = new InspectorPanel({
      onTransformChange: (_id, t) => this.applyInspectorTransform(t),
      onMaterialChange: (_id, m) => this.applyMaterialChange(m),
      onPhysicsTypeChange: (id, type) => this.applyPhysicsTypeChange(id, type),
    });

    this.overlay = new EditorOverlay();

    /* Build and append all panels */
    this.panels = [this.toolbarPanel, this.brushPanel, this.hierarchyPanel, this.inspectorPanel, this.overlay];
    for (const panel of this.panels) {
      panel.build();
      document.body.appendChild(panel.getElement());
    }

    /* ---- Gizmo ---- */
    this.gizmo = new TransformGizmo(
      this.renderer.camera,
      this.renderer.canvas,
      this.renderer.scene,
      (dragging) => this.onDragStateChanged(dragging),
      () => this.onGizmoObjectChanged(),
    );
    this.gizmo.setSnaps(this.grid.positionSnap, this.grid.rotationSnap, this.grid.scaleSnap);

    /* ---- Tools ---- */
    this.selectionTool = new SelectionTool();
    this.brushPlacementTool = new BrushPlacementTool({
      onFinished: () => this.switchTool("selection"),
      onBrushChanged: (brushId) => {
        this.brushPanel.setActiveBrush(brushId);
        this.refreshHint();
      },
    });
    this.glbPlacementTool = new GLBPlacementTool({
      levelManager: this.levelManager,
      onFinished: () => this.switchTool("selection"),
    });
    this.tools.set(this.selectionTool.id, this.selectionTool);
    this.tools.set(this.brushPlacementTool.id, this.brushPlacementTool);
    this.tools.set(this.glbPlacementTool.id, this.glbPlacementTool);
    this.activeTool = this.selectionTool;

    this.history.onChange = () => {
      this.dirty = true;
      this.syncToolbarState();
    };

    this.unsubs.push(
      this.eventBus.on("editor:toggle", () => this.toggle()),
      this.eventBus.on("level:loaded", () => {
        this.documentStale = true;
        if (this.active) this.adoptLevel();
      }),
      this.eventBus.on("level:unloaded", () => {
        this.documentStale = true;
        this.removePlayBar();
        this.setSelection(null);
        this.document.objects = [];
      }),
      // The pause menu covers the screen: step the editor's own UI out of its way.
      this.eventBus.on("menu:opened", () => {
        if (this.active) for (const panel of this.panels) panel.hide();
        if (this.playBar) this.playBar.style.display = "none";
      }),
      this.eventBus.on("menu:closed", () => {
        if (this.active) for (const panel of this.panels) panel.show();
        if (this.playBar) this.playBar.style.display = "";
      }),
    );

    window.addEventListener("beforeunload", this.onBeforeUnload);
    this.unsubs.push(() => window.removeEventListener("beforeunload", this.onBeforeUnload));
  }

  /* ==================================================================
   *  Public API
   * ================================================================== */

  isActive(): boolean {
    return this.active;
  }

  /** True while the game runs on a level this editor session is editing. */
  isPlayingFromEditor(): boolean {
    return !this.active && this.playBar !== null;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.freeCamera.update(dt);
    this.updateGridHeight();
    this.activeTool.update?.(this.buildToolContext(), dt);
    this.selectionHelper?.update();
  }

  dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    this.removePlayBar();
    for (const panel of this.panels) panel.dispose();
    this.gizmo.dispose(this.renderer.scene);
    this.grid.dispose(this.renderer.scene);
    this.clearSelectionHelper();
  }

  /** A plain snapshot of the editor for automated tests. */
  getDebugState(): {
    active: boolean;
    playing: boolean;
    levelName: string;
    dirty: boolean;
    selected: string | null;
    canUndo: boolean;
    canRedo: boolean;
    objects: { name: string; brush: string | null; position: number[]; scale: number[]; physics: string | null }[];
  } {
    return {
      active: this.active,
      playing: this.isPlayingFromEditor(),
      levelName: this.levelName,
      dirty: this.dirty,
      selected: this.document.selected?.name ?? null,
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
      objects: this.document.objects.map((obj) => ({
        name: obj.name,
        brush: obj.source.brush ?? null,
        position: obj.mesh.getWorldPosition(new THREE.Vector3()).toArray(),
        scale: obj.mesh.scale.toArray(),
        physics: obj.body ? (obj.physicsType ?? "static") : null,
      })),
    };
  }

  /** F1 and the Play button: switch between editing the level and playing it. */
  toggle(): void {
    if (this.active) {
      this.exit(true);
      return;
    }
    if (!this.levelManager.isCustomLevel()) {
      this.eventBus.emit("editor:unavailable", undefined);
      return;
    }
    this.enter();
  }

  /**
   * Leave the editor without starting play: the level is about to be replaced or unloaded.
   * Unsaved work is kept as a recovered copy in the browser rather than lost.
   */
  close(): void {
    const editing = this.active || this.playBar !== null;
    if (editing && this.dirty && this.document.objects.length > 0) {
      const name = `${this.levelName} (recovered)`;
      const existing = LevelSaveStore.list().find((entry) => entry.name === name);
      const created = existing ? LevelSaveStore.load(existing.key)?.created : undefined;
      for (const obj of this.document.objects) this.updateEditorObjectTransform(obj);
      if (LevelSaveStore.save(LevelSerializer.serialize(name, this.document.objects, created))) this.dirty = false;
    }
    if (this.active) this.exit(false);
    this.removePlayBar();
  }

  /** Start the level again from its Spawn piece, as the results card's "Play again" does. */
  restartPlay(): void {
    if (!this.isPlayingFromEditor()) return;
    this.host.endPlay();
    this.levelManager.resetDynamicBodies();
    this.host.beginPlay();
  }

  /* ==================================================================
   *  CSS injection
   * ================================================================== */

  private injectStyles(): void {
    if (document.getElementById("ke-editor-styles")) return;
    const link = document.createElement("link");
    link.id = "ke-editor-styles";
    link.rel = "stylesheet";
    link.href = new URL("./styles/editor.css", import.meta.url).href;
    document.head.appendChild(link);
  }

  /* ==================================================================
   *  Tool management
   * ================================================================== */

  private buildToolContext(): EditorToolContext {
    return {
      scene: this.renderer.scene,
      physicsWorld: this.physicsWorld,
      camera: this.renderer.camera,
      canvas: this.renderer.canvas,
      gizmo: this.gizmo,
      snapGrid: this.grid,
      raycaster: this.raycaster,
      mouse: this.mouse,
      editorObjects: this.document.objects,
      selected: this.document.selected,
      setSelection: (obj) => this.setSelection(obj),
      placeObject: (entry) => this.placeObject(entry),
      notify: (text) => this.overlay.notify(text),
    };
  }

  private switchTool(toolId: string): void {
    const tool = this.tools.get(toolId);
    if (!tool || tool === this.activeTool) return;
    const ctx = this.buildToolContext();
    this.activeTool.deactivate?.(ctx);
    this.activeTool = tool;
    this.activeTool.activate?.(ctx);
    this.refreshHint();
  }

  /* ==================================================================
   *  Enter / Exit
   * ================================================================== */

  private enter(): void {
    this.active = true;
    this.removePlayBar();

    // The game stops; anything it moved goes back and the markers stand in for its objects.
    this.host.endPlay();
    this.levelManager.resetDynamicBodies();
    this.gameLoop.setSimulationEnabled(false);
    this.interactionManager.setEnabled(false);
    this.player.setActive(false);
    this.player.setEnabled(false);
    exitPointerLockIfSupported();
    this.renderer.canvas.style.cursor = "default";
    this.eventBus.emit("editor:opened", undefined);

    if (this.documentStale) this.adoptLevel();
    this.levelManager.setMarkersVisible(true);

    if (this.cameraPose) {
      this.renderer.camera.position.copy(this.cameraPose.position);
      this.renderer.camera.quaternion.copy(this.cameraPose.quaternion);
    } else {
      this.frameLevel();
    }
    this.freeCamera.enable();
    this.grid.setVisible(this.gridWasVisible);
    for (const panel of this.panels) panel.show();
    this.syncHierarchy();
    this.syncToolbarState();
    this.refreshHint();
    this.bindEditorInput();
    this.renderer.canvas.addEventListener("dragover", this.onDragOver);
    this.renderer.canvas.addEventListener("drop", this.onDrop);

    if (!localStorage.getItem(HELP_SEEN_KEY)) {
      localStorage.setItem(HELP_SEEN_KEY, "1");
      this.overlay.toggleHelp();
    }
  }

  private exit(startPlay: boolean): void {
    this.active = false;
    for (const obj of this.document.objects) this.updateEditorObjectTransform(obj);
    this.cameraPose = {
      position: this.renderer.camera.position.clone(),
      quaternion: this.renderer.camera.quaternion.clone(),
    };
    this.overlay.closeDialogs();
    this.activeTool.deactivate?.(this.buildToolContext());
    this.activeTool = this.selectionTool;
    this.brushPanel.setActiveBrush(null);
    this.setSelection(null);
    this.unbindEditorInput();
    this.renderer.canvas.removeEventListener("dragover", this.onDragOver);
    this.renderer.canvas.removeEventListener("drop", this.onDrop);
    this.freeCamera.disable();
    this.gridWasVisible = this.grid.isVisible();
    this.grid.setVisible(false);
    for (const panel of this.panels) panel.hide();

    this.levelManager.captureDynamicHomes();
    this.levelManager.refreshSpawnPointFromMarkers();
    this.levelManager.setMarkersVisible(false);
    this.gameLoop.setSimulationEnabled(true);
    this.interactionManager.setEnabled(true);
    this.player.setActive(true);
    this.player.setEnabled(true);
    this.renderer.canvas.style.cursor = "";
    this.eventBus.emit("editor:closed", undefined);

    if (startPlay) {
      this.host.beginPlay();
      this.showPlayBar();
    }
  }

  /** Bar shown while playing a level from the editor: the way back in. */
  private showPlayBar(): void {
    this.removePlayBar();
    const bar = document.createElement("div");
    bar.className = "ke-toolbar ke-playtest-bar";
    const button = document.createElement("button");
    button.className = "ke-btn ke-btn-stop";
    button.title = "Back to the editor (F1)";
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("width", "14");
    icon.setAttribute("height", "14");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("fill", "currentColor");
    const square = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    square.setAttribute("x", "4");
    square.setAttribute("y", "4");
    square.setAttribute("width", "16");
    square.setAttribute("height", "16");
    square.setAttribute("rx", "3");
    icon.appendChild(square);
    const label = document.createElement("span");
    label.textContent = "Back to editor";
    const key = document.createElement("kbd");
    key.className = "ke-kbd";
    key.textContent = "F1";
    button.append(icon, label, key);
    button.addEventListener("click", () => this.toggle());
    bar.appendChild(button);
    document.body.appendChild(bar);
    this.playBar = bar;
  }

  private removePlayBar(): void {
    this.playBar?.remove();
    this.playBar = null;
  }

  /**
   * Look down at the level from behind and above: the view the editor opens with. Framed on
   * the solid pieces (a balloon high in the sky would push the ground out of view), and aimed
   * a little short of the middle so the level sits above the piece palette.
   */
  private frameLevel(): void {
    const bounds = new THREE.Box3();
    for (const obj of this.document.objects) if (obj.body) bounds.expandByObject(obj.mesh);
    if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 1, 5));
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const radius = THREE.MathUtils.clamp(Math.max(size.x, size.z) / 2, 5, 30);
    const camera = this.renderer.camera;
    camera.position.set(center.x, center.y + radius * 0.75 + 3, center.z + radius * 1.15 + 3);
    camera.lookAt(center.x, center.y, center.z + radius * 0.28);
  }

  /* ==================================================================
   *  Input binding
   * ================================================================== */

  private bindEditorInput(): void {
    this.renderer.canvas.addEventListener("mousedown", this.onMouseDown);
    this.renderer.canvas.addEventListener("mousemove", this.onMouseMove);
    // Use capture phase so editor Escape handling fires BEFORE InputManager's
    // bubble-phase handler (which unconditionally fires menu:toggle on Escape).
    window.addEventListener("keydown", this.onKeyDown, true);
  }

  private unbindEditorInput(): void {
    this.renderer.canvas.removeEventListener("mousedown", this.onMouseDown);
    this.renderer.canvas.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("keydown", this.onKeyDown, true);
  }

  private onBeforeUnload = (e: BeforeUnloadEvent): void => {
    if (this.dirty && (this.active || this.playBar)) e.preventDefault();
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.active) return;
    if (e.button === 2 || e.button === 1) return; // right/middle drive the camera
    this.updateMouse(e);
    this.activeTool.onPointerDown?.(this.buildToolContext(), e);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.active) this.updateMouse(e);
  };

  private updateMouse(e: MouseEvent): void {
    const rect = this.renderer.canvas.getBoundingClientRect();
    this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.active) return;

    // Ignore keyboard shortcuts when typing in an input or contenteditable
    const target = e.target as HTMLElement;
    const tag = target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (target?.isContentEditable) return;

    const cmd = isMac() ? e.metaKey : e.ctrlKey;

    // Escape peels back one layer at a time: dialog, placement, selection, then the pause menu.
    if (e.code === "Escape") {
      const handled =
        this.overlay.closeDialogs() ||
        this.activeTool.onKeyDown?.(this.buildToolContext(), e) ||
        (this.document.selected ? (this.setSelection(null), true) : false);
      if (handled) e.stopImmediatePropagation();
      return;
    }

    if (cmd) {
      const action: Record<string, () => void> = {
        KeyP: () => this.toggle(),
        KeyS: () => this.saveLevel(),
        KeyO: () => this.openLevelBrowser(),
        KeyD: () => void this.duplicateSelection(),
        KeyZ: () => (e.shiftKey ? this.redo() : this.undo()),
        KeyY: () => this.redo(),
      };
      const run = action[e.code];
      if (run) {
        e.preventDefault();
        run();
      }
      return;
    }

    // While the right mouse button is held the letter keys fly the camera.
    if (this.freeCamera.isLooking()) return;

    if (e.code === "Slash" || e.code === "KeyH") {
      this.overlay.toggleHelp();
      return;
    }

    if (this.activeTool.onKeyDown?.(this.buildToolContext(), e)) return;

    if (e.code === "KeyW") this.setTransformMode("translate");
    if (e.code === "KeyE") this.setTransformMode("rotate");
    if (e.code === "KeyR") this.setTransformMode("scale");
    if (e.code === "KeyG") this.toggleGrid();
    if (e.code === "KeyX") this.toggleSnap();
    if (e.code === "KeyF") this.focusSelection();
    if (e.code === "Delete" || e.code === "Backspace") {
      this.deleteSelection();
      e.preventDefault();
    }

    // Number keys pick from the open tab of the piece palette.
    const digit = e.code.match(/^Digit([1-9])$/);
    if (digit && !e.altKey) {
      const brushId = this.brushPanel.brushAt(Number(digit[1]) - 1);
      if (brushId) this.onBrushSelected(this.brushPlacementTool.getActiveBrushId() === brushId ? null : brushId);
    }
  };

  /** Check if a DOM target is inside any panel element. */
  private isOnPanel(target: Node | null): boolean {
    return Boolean(target && this.panels.some((panel) => panel.getElement().contains(target)));
  }

  /* ==================================================================
   *  GLB import (delegates to GLBPlacementTool)
   * ================================================================== */

  private onImportGLB(): void {
    this.switchTool("glb-placement");
    this.glbPlacementTool.openFilePicker(this.buildToolContext());
  }

  private onDragOver = (e: DragEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  };

  private onDrop = (e: DragEvent): void => {
    if (!this.active || this.isOnPanel(e.target as Node)) return;
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (file.name.endsWith(".glb") || file.name.endsWith(".gltf")) {
      this.switchTool("glb-placement");
      void this.glbPlacementTool.importFile(this.buildToolContext(), file);
    } else if (file.name.endsWith(".json")) {
      void this.importLevelFile(file);
    }
  };

  /* ==================================================================
   *  Brush selection (delegates to BrushPlacementTool)
   * ================================================================== */

  private onBrushSelected(brushId: string | null): void {
    if (!brushId) {
      this.brushPanel.setActiveBrush(null);
      this.switchTool("selection");
      this.refreshHint();
      return;
    }
    this.setSelection(null);
    this.switchTool("brush-placement");
    this.brushPlacementTool.startBrush(this.buildToolContext(), brushId);
    this.refreshHint();
  }

  /* ==================================================================
   *  Selection
   * ================================================================== */

  private selectById(id: string | null): void {
    this.setSelection(id ? (this.document.findById(id) ?? null) : null);
  }

  private setSelection(obj: EditorObject | null): void {
    this.document.selected = obj;
    this.gizmo.attach(obj?.mesh ?? null);
    this.inspectorPanel.setSelection(obj);
    this.hierarchyPanel.setSelection(obj?.id ?? null);
    this.setSelectionHelper(obj?.mesh ?? null);
    this.eventBus.emit("editor:objectSelected", obj ? { id: obj.id } : null);
    this.refreshHint();
  }

  /** Frame the camera on the selected object (F key). */
  private focusSelection(): void {
    const obj = this.document.selected;
    if (!obj) return;

    const box = new THREE.Box3().setFromObject(obj.mesh);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const dist = Math.max(Math.max(size.x, size.y, size.z) * 1.5, 2);
    const cam = this.renderer.camera;
    const dir = new THREE.Vector3().subVectors(cam.position, center).normalize();
    if (dir.lengthSq() < 0.001) dir.set(0, 0.5, 1).normalize();

    cam.position.copy(center).addScaledVector(dir, dist);
    cam.lookAt(center);
    this.freeCamera.syncFromCamera();
  }

  private setSelectionHelper(target: THREE.Object3D | null): void {
    this.clearSelectionHelper();
    if (!target) return;

    // BoxHelper tracks the object's world-space bounds and is never part of the level.
    const helper = new THREE.BoxHelper(target, 0x4fc3f7);
    const material = helper.material as THREE.LineBasicMaterial;
    material.depthTest = false;
    material.transparent = true;
    material.opacity = 0.85;
    this.renderer.scene.add(helper);
    this.selectionHelper = helper;
  }

  private clearSelectionHelper(): void {
    if (!this.selectionHelper) return;
    this.renderer.scene.remove(this.selectionHelper);
    this.selectionHelper.geometry.dispose();
    (this.selectionHelper.material as THREE.Material).dispose();
    this.selectionHelper = null;
  }

  /* ==================================================================
   *  Document: a view over the objects the level owns
   * ================================================================== */

  /** Read the level LevelManager holds into a fresh document. Undo history starts over. */
  private adoptLevel(): void {
    this.setSelection(null);
    const objects: EditorObject[] = [];
    const byMesh = new Map<THREE.Object3D, EditorObject>();
    for (const mesh of this.levelManager.getLevelObjects()) {
      if (!mesh.userData.editorSource) continue;
      const obj = this.buildEditorObject(mesh);
      objects.push(obj);
      byMesh.set(mesh, obj);
    }
    for (const obj of objects) {
      const parent = obj.mesh.parent ? byMesh.get(obj.mesh.parent) : undefined;
      if (!parent) continue;
      obj.parentId = parent.id;
      parent.children?.push(obj.id);
    }
    this.document.objects = objects;
    this.documentStale = false;
    this.cameraPose = null;

    const meta = this.levelManager.getLevelMeta();
    this.levelName = meta.name || UNTITLED;
    this.levelCreated = meta.created;
    const stored = LevelSaveStore.list().find((entry) => entry.name === this.levelName);
    const sameLevel = stored ? LevelSaveStore.load(stored.key)?.created === meta.created : false;
    this.savedName = sameLevel ? this.levelName : null;

    this.history.clear();
    this.dirty = false;
    this.levelManager.setMarkersVisible(true);
    if (this.active) {
      this.frameLevel();
      this.freeCamera.syncFromCamera();
      this.syncHierarchy();
      this.syncToolbarState();
      this.refreshHint();
    }
  }

  /** The level's per-object editor data, created on first use for objects the editor makes. */
  private entryData(obj: EditorObject): EditorEntryData {
    const data = obj.mesh.userData as { editorEntry?: EditorEntryData };
    data.editorEntry ??= {
      locked: obj.locked ?? false,
      visible: obj.visible ?? true,
      spawnTag: obj.spawnTag,
      brushParams: obj.brushParams,
      physicsType: obj.physicsType ?? "static",
    };
    return data.editorEntry;
  }

  private buildEditorObject(mesh: THREE.Object3D): EditorObject {
    const data = mesh.userData as { editorSource: EditorObject["source"]; editorEntry?: EditorEntryData };
    const physics = this.levelManager.getObjectPhysics(mesh);
    if (physics) this.colliderScales.set(mesh, mesh.getWorldScale(new THREE.Vector3()));

    // Only a single mesh has one material to edit; multi-part pieces keep their own look.
    let material: EditorObject["material"];
    const standard = (mesh as THREE.Mesh).isMesh ? ((mesh as THREE.Mesh).material as THREE.MeshStandardMaterial) : null;
    if (standard?.isMeshStandardMaterial) {
      material = {
        color: `#${standard.color.getHexString()}`,
        roughness: standard.roughness,
        metalness: standard.metalness,
        emissive: `#${standard.emissive.getHexString()}`,
        emissiveIntensity: standard.emissiveIntensity,
        opacity: standard.opacity,
      };
    }

    return {
      id: mesh.uuid,
      name: mesh.name || "Object",
      mesh,
      body: physics?.body,
      collider: physics?.collider,
      source: data.editorSource,
      transform: {
        position: [mesh.position.x, mesh.position.y, mesh.position.z],
        rotation: [mesh.rotation.x, mesh.rotation.y, mesh.rotation.z],
        scale: [mesh.scale.x, mesh.scale.y, mesh.scale.z],
      },
      parentId: null,
      children: [],
      visible: data.editorEntry?.visible ?? true,
      locked: data.editorEntry?.locked ?? false,
      material,
      brushParams: data.editorEntry?.brushParams,
      physicsType: data.editorEntry?.physicsType ?? "static",
      spawnTag: data.editorEntry?.spawnTag,
    };
  }

  /** Ask the level for a new object and add it to the document. */
  private async createObject(entry: SerializedObject, parent?: EditorObject): Promise<EditorObject | null> {
    const mesh = await this.levelManager.spawnEntry(entry, parent?.mesh);
    if (!mesh) return null;
    const obj = this.buildEditorObject(mesh);
    if (parent) {
      obj.parentId = parent.id;
      parent.children ??= [];
      parent.children.push(obj.id);
    }
    this.document.objects.push(obj);
    return obj;
  }

  /** Tool entry point: create a piece, make it undoable and select it. */
  private async placeObject(entry: NewObjectEntry): Promise<EditorObject | null> {
    const obj = await this.createObject({ ...entry, id: "", parentId: null });
    if (!obj) return null;
    this.pushAddCommand(obj, [obj]);
    this.setSelection(obj);
    return obj;
  }

  private pushAddCommand(root: EditorObject, subtree: EditorObject[]): void {
    this.history.push({
      execute: () => this.attachSubtree(root, subtree),
      undo: () => this.detachSubtree(root, subtree),
    });
  }

  /** Put a piece and everything under it into the level (first time, redo, or undo of a delete). */
  private attachSubtree(root: EditorObject, subtree: EditorObject[]): void {
    const parent = root.parentId ? this.document.findById(root.parentId) : undefined;
    if (!parent) root.parentId = null;
    if (!root.mesh.parent) (parent?.mesh ?? this.renderer.scene).add(root.mesh);
    if (parent) {
      parent.children ??= [];
      if (!parent.children.includes(root.id)) parent.children.push(root.id);
    }
    for (const obj of subtree) {
      if (!this.document.objects.includes(obj)) this.document.objects.push(obj);
      obj.body?.setEnabled(true);
      this.levelManager.addLevelObject(obj.mesh);
      this.eventBus.emit("editor:objectAdded", { id: obj.id });
    }
    this.syncHierarchy();
  }

  /** Take a piece and everything under it out of the level, keeping it whole for an undo. */
  private detachSubtree(root: EditorObject, subtree: EditorObject[]): void {
    if (this.document.selected && subtree.includes(this.document.selected)) this.setSelection(null);
    root.mesh.parent?.remove(root.mesh);
    const parent = root.parentId ? this.document.findById(root.parentId) : undefined;
    if (parent?.children) parent.children = parent.children.filter((id) => id !== root.id);
    for (const obj of subtree) {
      obj.body?.setEnabled(false);
      this.levelManager.removeLevelObject(obj.mesh);
      this.eventBus.emit("editor:objectRemoved", { id: obj.id });
    }
    this.document.objects = this.document.objects.filter((obj) => !subtree.includes(obj));
    this.syncHierarchy();
  }

  /* ==================================================================
   *  Hierarchy operations
   * ================================================================== */

  private deleteById(id: string): void {
    const obj = this.document.findById(id);
    if (!obj) return;
    const subtree = this.document.subtree(obj);
    this.history.push({
      execute: () => this.detachSubtree(obj, subtree),
      undo: () => this.attachSubtree(obj, subtree),
    });
  }

  private deleteSelection(): void {
    if (this.document.selected) this.deleteById(this.document.selected.id);
  }

  private async duplicateSelection(): Promise<void> {
    if (this.document.selected) await this.duplicateById(this.document.selected.id);
  }

  /** Copy a piece and everything under it, one grid step to the side. */
  private async duplicateById(id: string): Promise<void> {
    const root = this.document.findById(id);
    if (!root) return;
    const originals = this.document.subtree(root);
    for (const obj of originals) this.updateEditorObjectTransform(obj);
    const entries = LevelSerializer.serialize("", originals).objects;
    const copies = new Map<string, EditorObject>();
    let copyRoot: EditorObject | null = null;
    for (const entry of entries) {
      const isRoot = entry.id === root.id;
      const parent = isRoot
        ? root.parentId
          ? this.document.findById(root.parentId)
          : undefined
        : copies.get(entry.parentId ?? "");
      const transform = structuredClone(entry.transform);
      if (isRoot) {
        transform.position[0] += 1;
        transform.position[2] += 1;
      }
      const copy = await this.createObject(
        { ...entry, id: "", name: isRoot ? `${entry.name} copy` : entry.name, transform },
        parent,
      );
      if (!copy) continue;
      copies.set(entry.id, copy);
      if (isRoot) copyRoot = copy;
    }
    if (!copyRoot) return;
    this.pushAddCommand(copyRoot, [...copies.values()]);
    this.setSelection(copyRoot);
  }

  private renameObject(id: string, name: string): void {
    const obj = this.document.findById(id);
    const next = name.trim();
    if (!obj || !next || next === obj.name) return;
    const previous = obj.name;
    const apply = (value: string): void => {
      this.document.renameById(id, value);
      this.syncHierarchy();
    };
    this.history.push({ execute: () => apply(next), undo: () => apply(previous) });
  }

  /* ==================================================================
   *  Undoable edits from the inspector
   * ================================================================== */

  /**
   * Record an edit the user is making through a form control. The first run comes from the
   * control itself, so the inspector is only refreshed on undo and redo.
   */
  private pushEdit(mergeKey: string, apply: (refreshInspector: boolean) => void, revert: () => void): void {
    let fromControl = true;
    this.history.push({
      mergeKey,
      execute: () => {
        apply(!fromControl);
        fromControl = false;
      },
      undo: revert,
    });
  }

  private applyMaterialChange(material: MaterialState): void {
    const obj = this.document.selected;
    if (!obj?.material) return;
    const before = { ...obj.material };
    const after = { ...material };
    this.pushEdit(
      `material:${obj.id}`,
      (refresh) => this.setMaterial(obj, after, refresh),
      () => this.setMaterial(obj, before, true),
    );
  }

  private setMaterial(obj: EditorObject, material: MaterialState, refreshInspector: boolean): void {
    const mat = (obj.mesh as THREE.Mesh).material as THREE.MeshStandardMaterial;
    mat.color.set(material.color);
    mat.roughness = material.roughness;
    mat.metalness = material.metalness;
    mat.emissive.set(material.emissive);
    mat.emissiveIntensity = material.emissiveIntensity;
    mat.opacity = material.opacity;
    // Only a change of the transparent flag needs a new shader; the rest are uniforms.
    const needsTransparent = material.opacity < 1;
    if (mat.transparent !== needsTransparent) {
      mat.transparent = needsTransparent;
      mat.needsUpdate = true;
    }
    obj.material = { ...material };
    if (refreshInspector && this.document.selected === obj) this.inspectorPanel.setSelection(obj);
  }

  private applyPhysicsTypeChange(id: string, type: "static" | "dynamic" | "kinematic"): void {
    const obj = this.document.findById(id);
    const before = obj?.physicsType ?? "static";
    if (!obj?.body || before === type) return;
    this.history.push({
      execute: () => this.setPhysicsType(obj, type),
      undo: () => this.setPhysicsType(obj, before),
    });
  }

  private setPhysicsType(obj: EditorObject, type: "static" | "dynamic" | "kinematic"): void {
    obj.physicsType = type;
    this.entryData(obj).physicsType = type;
    this.rebuildPhysics(obj);
    if (this.document.selected === obj) this.inspectorPanel.setSelection(obj);
  }

  private applyInspectorTransform(transform: EditorObject["transform"]): void {
    const obj = this.document.selected;
    if (!obj) return;
    const clampScale = (value: number): number => (Math.abs(value) < MIN_SCALE ? MIN_SCALE : value);
    const before = this.readTransform(obj);
    const after: TransformState = {
      position: new THREE.Vector3(...transform.position),
      rotation: new THREE.Euler(...transform.rotation),
      scale: new THREE.Vector3(...transform.scale.map(clampScale)),
    };
    this.pushEdit(
      `transform:${obj.id}`,
      (refresh) => this.applyTransform(obj, after, refresh),
      () => this.applyTransform(obj, before, true),
    );
  }

  /* ==================================================================
   *  Gizmo callbacks
   * ================================================================== */

  private onDragStateChanged(dragging: boolean): void {
    const target = this.document.selected;
    if (dragging && target) {
      this.dragStartTransform = this.readTransform(target);
    } else if (!dragging && target && this.dragStartTransform) {
      const before = this.dragStartTransform;
      const after = this.readTransform(target);
      this.dragStartTransform = null;
      this.history.push({
        execute: () => this.applyTransform(target, after, true),
        undo: () => this.applyTransform(target, before, true),
      });
    }
  }

  private onGizmoObjectChanged(): void {
    const obj = this.document.selected;
    if (!obj) return;
    if (Math.abs(obj.mesh.scale.x) < MIN_SCALE) obj.mesh.scale.x = MIN_SCALE;
    if (Math.abs(obj.mesh.scale.y) < MIN_SCALE) obj.mesh.scale.y = MIN_SCALE;
    if (Math.abs(obj.mesh.scale.z) < MIN_SCALE) obj.mesh.scale.z = MIN_SCALE;
    this.updateEditorObjectTransform(obj);
    this.syncPhysics(obj);
    this.inspectorPanel.setSelection(obj);
  }

  /* ==================================================================
   *  Transform mode, snap, grid and toolbar sync
   * ================================================================== */

  private setTransformMode(mode: TransformMode): void {
    this.currentTransformMode = mode;
    this.gizmo.setMode(mode);
    this.toolbarPanel.setActiveMode(mode);
  }

  private toggleSnap(): void {
    this.grid.toggleSnap();
    if (this.grid.enabled) {
      this.gizmo.setSnaps(this.grid.positionSnap, this.grid.rotationSnap, this.grid.scaleSnap);
    } else {
      this.gizmo.setSnaps(null, null, null);
    }
    this.toolbarPanel.setSnapActive(this.grid.enabled);
  }

  private toggleGrid(): void {
    this.grid.toggleGrid();
    this.toolbarPanel.setGridActive(this.grid.isVisible());
  }

  private syncToolbarState(): void {
    this.toolbarPanel.setActiveMode(this.currentTransformMode);
    this.toolbarPanel.setSnapActive(this.grid.enabled);
    this.toolbarPanel.setGridActive(this.grid.isVisible());
    this.toolbarPanel.setHistoryState(this.history.canUndo(), this.history.canRedo());
    this.toolbarPanel.setLevelName(this.levelName, this.dirty);
  }

  private markDirty(): void {
    this.dirty = true;
    this.syncToolbarState();
  }

  private undo(): void {
    if (!this.history.undo()) this.overlay.notify("Nothing to undo");
  }

  private redo(): void {
    if (!this.history.redo()) this.overlay.notify("Nothing to redo");
  }

  /** The line of guidance under the toolbar: what the current tool or selection can do. */
  private refreshHint(hoveredBrushId: string | null = null): void {
    if (!this.active) return;
    const brush = getBrushById(hoveredBrushId ?? this.brushPlacementTool.getActiveBrushId() ?? "");
    if (brush && hoveredBrushId && hoveredBrushId !== this.brushPlacementTool.getActiveBrushId()) {
      this.overlay.setHint(`${brush.label}: ${brush.hint ?? ""}`);
    } else if (brush) {
      this.overlay.setHint(
        `${brush.label}: ${brush.hint ?? ""}  Click to place, Shift+click to place more, R to turn, Esc to stop.`,
      );
    } else if (this.glbPlacementTool.isPlacing()) {
      this.overlay.setHint("Click to place the model, Esc to cancel.");
    } else if (this.document.selected) {
      this.overlay.setHint("W move, E rotate, R scale, F focus, Ctrl+D duplicate, Delete to remove.");
    } else if (!this.document.objects.some((obj) => obj.source.brush === "spawn")) {
      this.overlay.setHint("Add a Spawn piece so the hero knows where to start. Press ? for all controls.");
    } else {
      this.overlay.setHint(
        "Pick a piece below, or click one in the level. Hold the right mouse button to look around. ? for help.",
      );
    }
  }

  /* ==================================================================
   *  Transform helpers
   * ================================================================== */

  private readTransform(obj: EditorObject): TransformState {
    return {
      position: obj.mesh.position.clone(),
      rotation: obj.mesh.rotation.clone(),
      scale: obj.mesh.scale.clone(),
    };
  }

  private updateEditorObjectTransform(obj: EditorObject): void {
    obj.transform.position = [obj.mesh.position.x, obj.mesh.position.y, obj.mesh.position.z];
    obj.transform.rotation = [obj.mesh.rotation.x, obj.mesh.rotation.y, obj.mesh.rotation.z];
    obj.transform.scale = [obj.mesh.scale.x, obj.mesh.scale.y, obj.mesh.scale.z];
  }

  private applyTransform(obj: EditorObject, transform: TransformState, refreshInspector: boolean): void {
    obj.mesh.position.copy(transform.position);
    obj.mesh.rotation.copy(transform.rotation);
    obj.mesh.scale.copy(transform.scale);
    this.updateEditorObjectTransform(obj);
    this.syncPhysics(obj);
    if (refreshInspector && this.document.selected === obj) this.inspectorPanel.setSelection(obj);
  }

  /** Bring the bodies of a piece and everything under it in line with their visuals. */
  private syncPhysics(root: EditorObject): void {
    root.mesh.updateMatrixWorld(true);
    for (const obj of this.document.subtree(root)) {
      if (!obj.body) continue;
      const built = this.colliderScales.get(obj.mesh);
      // A collider's shape is fixed when it is made, so a new scale needs a new collider.
      if (!built || built.distanceToSquared(obj.mesh.getWorldScale(_scale)) > 1e-8) this.rebuildPhysics(obj);
      else syncBodyToObject(obj.body, obj.mesh);
    }
  }

  private rebuildPhysics(obj: EditorObject): void {
    const physics = this.levelManager.rebuildObjectPhysics(obj.mesh, obj.physicsType ?? "static");
    obj.body = physics?.body;
    obj.collider = physics?.collider;
    this.colliderScales.set(obj.mesh, obj.mesh.getWorldScale(new THREE.Vector3()));
  }

  /* ==================================================================
   *  Grid height (follows the floor under the camera)
   * ================================================================== */

  private updateGridHeight(): void {
    const camPos = this.renderer.camera.position;
    const originY = camPos.y + 0.5;
    const origin = new RAPIER.Vector3(camPos.x, originY, camPos.z);
    const dir = new RAPIER.Vector3(0, -1, 0);
    let exclude: RAPIER.Collider | undefined;
    for (let i = 0; i < 3; i += 1) {
      const hit = this.physicsWorld.castRay(origin, dir, 400, exclude, undefined, (c) => !c.isSensor());
      if (!hit) return;
      const n = this.physicsWorld.castRayAndGetNormal(origin, dir, hit.timeOfImpact + 0.001, exclude);
      if (n?.normal?.y != null && n.normal.y > 0.25) {
        this.grid.setHeight(originY - hit.timeOfImpact);
        return;
      }
      exclude = hit.collider;
    }
  }

  /* ==================================================================
   *  Panel sync
   * ================================================================== */

  private syncHierarchy(): void {
    this.hierarchyPanel.setObjects(this.document.objects);
  }

  /* ==================================================================
   *  Save / Open / Export
   * ================================================================== */

  private serializeLevel(name: string): LevelData {
    for (const obj of this.document.objects) this.updateEditorObjectTransform(obj);
    return LevelSerializer.serialize(name, this.document.objects, this.levelCreated ?? undefined);
  }

  private renameLevel(name: string): void {
    const next = name.trim() || UNTITLED;
    if (next === this.levelName) return;
    this.levelName = next;
    this.markDirty();
  }

  /**
   * Save to this browser under the level's name. A name that belongs to a different saved
   * level is never overwritten: this one gets a number instead.
   */
  private saveLevel(): void {
    const taken = new Set(LevelSaveStore.list().map((entry) => entry.name));
    let name = this.levelName;
    if (name !== this.savedName && taken.has(name)) {
      let n = 2;
      while (taken.has(`${this.levelName} ${n}`)) n++;
      name = `${this.levelName} ${n}`;
    }
    const data = this.serializeLevel(name);
    if (!LevelSaveStore.save(data)) {
      this.overlay.notify("This browser's storage is full. Use Export to keep the level as a file.", "warning");
      return;
    }
    this.levelName = name;
    this.savedName = name;
    this.levelCreated = data.created;
    this.levelManager.setLevelMeta({ name, created: data.created });
    this.dirty = false;
    this.syncToolbarState();
    this.overlay.notify(`Saved "${name}". Find it under Create Level in the main menu.`, "success");
    this.eventBus.emit("editor:saved", { name });
  }

  private exportLevel(): void {
    const data = this.serializeLevel(this.levelName);
    LevelSerializer.download(data);
    this.overlay.notify(`Exported ${data.name}.json`, "success");
  }

  private openLevelBrowser(): void {
    this.overlay.openLevelBrowser({
      levels: LevelSaveStore.list(),
      unsavedName: this.dirty ? this.levelName : null,
      onOpen: (key) => {
        const data = LevelSaveStore.load(key);
        if (data) void this.replaceLevel(data);
        else this.overlay.notify("That level could not be read.", "warning");
      },
      onNew: (kind) => void this.replaceLevel(kind === "starter" ? createStarterLevel() : createEmptyLevel()),
      onImportFile: () => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json";
        input.addEventListener("change", () => {
          const file = input.files?.[0];
          if (file) void this.importLevelFile(file);
        });
        input.click();
      },
    });
  }

  private async importLevelFile(file: File): Promise<void> {
    const data = await LevelSerializer.loadFromFile(file);
    if (data) await this.replaceLevel(data);
    else this.overlay.notify(`${file.name} is not a level file.`, "warning");
  }

  /** Swap the level being edited for another one. The level:loaded event rebuilds the document. */
  private async replaceLevel(data: LevelData): Promise<void> {
    this.overlay.closeDialogs();
    try {
      await this.levelManager.loadFromJSON(data);
      this.overlay.notify(`Opened "${data.name}"`, "success");
      this.eventBus.emit("editor:loaded", { name: data.name });
    } catch (err) {
      console.error("[Editor] Failed to open level:", err);
      this.overlay.notify("That level could not be opened.", "warning");
    }
  }
}
