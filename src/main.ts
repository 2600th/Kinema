import { shouldUseCompatibilityRenderer } from "@core/mobilePlatform";
import { type EventMap, type InputState, NULL_INPUT } from "@core/types";
import { detectGraphicsProfile, readDeviceHints } from "@renderer/qualityTier";
import * as THREE from "three";
import "./ui/theme.css";

function showBootstrapError(err: unknown): void {
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const pre = document.createElement("pre");
  pre.style.cssText = [
    "position:fixed",
    "inset:0",
    "margin:0",
    "padding:24px",
    "background:#111",
    "color:#f7f7f7",
    'font:14px/1.5 Consolas, "Courier New", monospace',
    "white-space:pre-wrap",
    "z-index:99999",
  ].join(";");
  pre.textContent = `[Kinema] Fatal bootstrap error\n\n${message}`;
  if (document.body) {
    document.body.appendChild(pre);
  }
}

async function bootstrap(): Promise<void> {
  if (__VERCEL_ANALYTICS__) {
    void import("@vercel/analytics").then(({ inject }) => inject());
  }

  const bootstrapParams = new URLSearchParams(window.location.search);
  const forceWebGL = /^(1|true)$/i.test(bootstrapParams.get("forceWebGL") ?? "");
  const allowExperimentalRenderer = /^(1|true)$/i.test(bootstrapParams.get("experimentalRenderer") ?? "");

  // Rapier's WASM streams in with the dynamic imports below (PhysicsWorld imports it), so it
  // downloads and compiles in parallel with the renderer, level and UI chunks.
  // Dynamic imports — parallelized so bundler/browser can fetch all chunks concurrently.
  const [
    { RendererManager },
    { PhysicsWorld },
    { GameLoop },
    { EventBus },
    { InputManager },
    { LevelManager },
    { PlayerController },
    { OrbitFollowCamera },
    { InteractionManager },
    { UIManager },
    { UserSettingsStore },
    { AudioManager, createSilentAudioController },
    { VehicleManager },
    { MenuManager },
    { LevelSaveStore },
    { isShowcaseStationKey, PROCEDURAL_REVIEW_SPAWN_ORDER, resolveProceduralReviewSpawn },
    { Game },
    { AssetLoader },
  ] = await Promise.all([
    import("@renderer/RendererManager"),
    import("@physics/PhysicsWorld"),
    import("@core/GameLoop"),
    import("@core/EventBus"),
    import("@input/InputManager"),
    import("@level/LevelManager"),
    import("@character/PlayerController"),
    import("@camera/OrbitFollowCamera"),
    import("@interaction/InteractionManager"),
    import("@ui/UIManager"),
    import("@core/UserSettings"),
    import("@audio/AudioManager"),
    import("@vehicle/VehicleManager"),
    import("@ui/menus/MenuManager"),
    import("@level/LevelSaveStore"),
    import("@level/ShowcaseLayout"),
    import("./Game"),
    import("@level/AssetLoader"),
  ]);

  const renderer = new RendererManager({
    forceWebGL,
    preferCompatibilityRenderer: shouldUseCompatibilityRenderer(window.navigator) && !allowExperimentalRenderer,
  });
  await renderer.init();
  // Wire KTX2 support early so all AssetLoader instances detect compressed texture formats.
  AssetLoader.initRendererSupport(renderer.renderer);
  const settings = UserSettingsStore.load({
    graphicsProfile: detectGraphicsProfile(readDeviceHints(navigator, renderer.supportsAdvancedGpuEffects())),
  });
  renderer.setGraphicsProfile(settings.value.graphicsProfile);
  renderer.setAntiAliasingMode(settings.value.aaMode);
  renderer.setResolutionScale(settings.value.resolutionScale);
  renderer.setDynamicResolutionEnabled(settings.value.dynamicResolution);
  renderer.setShadowsEnabled(settings.value.shadowsEnabled);
  renderer.setShadowQualityTier(settings.value.shadowQuality);
  renderer.setEnvironmentRotationDegrees(settings.value.envRotationDegrees);
  renderer.setCasEnabled(settings.value.casEnabled);
  renderer.setCasStrength(settings.value.casStrength);
  console.log("[Kinema] Renderer initialized");

  const eventBus = new EventBus();
  const physicsWorld = PhysicsWorld.create();
  const inputManager = new InputManager(eventBus, renderer.canvas);
  inputManager.setRawMouseInput(settings.value.rawMouseInput);
  inputManager.setGamepadTuning(settings.value.gamepadDeadzone, settings.value.gamepadCurve);
  inputManager.initTouchControls();
  const levelManager = new LevelManager(
    renderer.scene,
    physicsWorld,
    eventBus,
    renderer.maxAnisotropy,
    renderer.supportsAdvancedGpuEffects(),
  );
  levelManager.setGraphicsProfile(settings.value.graphicsProfile);
  levelManager.setShadowsEnabled(settings.value.shadowsEnabled);
  levelManager.setShadowQualityTier(settings.value.shadowQuality);
  const playerController = new PlayerController(physicsWorld, renderer.scene, eventBus, levelManager.getAssetLoader());
  const camera = new OrbitFollowCamera(renderer.camera, playerController, physicsWorld, eventBus);
  camera.setMouseSensitivity(settings.value.mouseSensitivity);
  camera.setInvertY(settings.value.invertY);
  renderer.camera.fov = settings.value.cameraFov;
  camera.setBaseFov(settings.value.cameraFov);
  renderer.camera.updateProjectionMatrix();
  const interactionManager = new InteractionManager(physicsWorld, playerController, eventBus);
  const uiManager = new UIManager(eventBus);
  let audioManager: import("@audio/AudioManager").AudioController;
  try {
    audioManager = new AudioManager(eventBus, playerController, inputManager, settings);
  } catch (err) {
    console.warn("[Kinema] Audio disabled due to browser compatibility issue:", err);
    audioManager = createSilentAudioController();
  }
  const vehicleManager = new VehicleManager(eventBus, playerController, camera, interactionManager);

  const game = new Game(
    renderer,
    physicsWorld,
    eventBus,
    inputManager,
    levelManager,
    playerController,
    camera,
    interactionManager,
    uiManager,
    settings,
    vehicleManager,
    audioManager,
  );

  const gameLoop = new GameLoop(game, renderer, physicsWorld);
  gameLoop.setHitstop(game.hitstop);
  let editorManager: import("@editor/EditorManager").EditorManager | null = null;
  const unsubEditorBootstrap = eventBus.on("editor:toggle", () => {
    // The editor edits custom levels only; on a built-in level there is nothing to load it for.
    if (!levelManager.isCustomLevel()) {
      eventBus.emit("editor:unavailable", undefined);
      return;
    }
    // First toggle: lazy-load the editor module, then let EditorManager own future toggles.
    void (async () => {
      if (editorManager) return;
      unsubEditorBootstrap();
      const { EditorManager } = await import("@editor/EditorManager");
      editorManager = new EditorManager(
        renderer,
        physicsWorld,
        eventBus,
        gameLoop,
        levelManager,
        playerController,
        interactionManager,
        {
          beginPlay: () => {
            game.teardownLevel();
            playerController.spawn(levelManager.getSpawnPoint());
            // Warm the Rapier query pipeline so first-tick raycasts are valid.
            physicsWorld.step();
            game.setupCustomLevel();
          },
          endPlay: () => game.teardownLevel(),
        },
      );
      game.setEditorManager(editorManager);
      editorManager.toggle();
    })();
  });

  let levelLoaded = false;
  type ProceduralRunDescriptor = {
    kind: "procedural";
    reviewSpawnKey: string | null;
    camYaw: number | null;
    camPitch: number | null;
  };
  type RunDescriptor =
    | ProceduralRunDescriptor
    | { kind: "station"; key: import("@level/ShowcaseLayout").ShowcaseStationKey }
    | { kind: "saved"; key: string }
    | { kind: "editor-blank" };
  let currentRun: RunDescriptor | null = null;
  let restartInFlight = false;
  let hasMenu = false;

  /** Yield to browser so CSS animations and paint can run */
  const yieldToRenderer = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  const parseFiniteParam = (value: string | null): number | null => {
    if (value == null) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const applyCameraPose = (yaw: number | null, pitch: number | null): void => {
    if (yaw == null || pitch == null) return;
    camera.snapToAngle(yaw, pitch);
  };

  const cloneRun = (run: RunDescriptor): RunDescriptor => {
    if (run.kind === "procedural") {
      return { ...run };
    }
    if (run.kind === "station" || run.kind === "saved") {
      return { ...run };
    }
    return { kind: "editor-blank" };
  };

  const getProceduralRunFromLocation = (): ProceduralRunDescriptor => {
    const params = new URLSearchParams(window.location.search);
    return {
      kind: "procedural",
      reviewSpawnKey: params.get("spawn"),
      camYaw: parseFiniteParam(params.get("camYaw")),
      camPitch: parseFiniteParam(params.get("camPitch")),
    };
  };

  const unloadCurrentRun = (): void => {
    if (!levelLoaded) return;
    game.teardownLevel();
    levelManager.unload();
    levelLoaded = false;
  };

  const prepareSceneLoad = async (): Promise<void> => {
    editorManager?.close();
    await uiManager.loadingScreen.show();
    // Start render loop with simulation DISABLED so the loading screen CSS
    // animations stay alive. Physics/game logic is skipped — only the renderer
    // paints frames (hidden behind the loading screen at z-index 1300).
    gameLoop.setSimulationEnabled(false);
    if (!gameLoop.isRunning()) gameLoop.start();
    unloadCurrentRun();
    await yieldToRenderer();
  };

  const finishSceneLoad = async (): Promise<void> => {
    gameLoop.setSimulationEnabled(true);
    await uiManager.loadingScreen.hide();
    levelLoaded = true;
  };

  const startGame = async (descriptor = getProceduralRunFromLocation()): Promise<void> => {
    await prepareSceneLoad();
    const reviewSpawn = descriptor.reviewSpawnKey ? resolveProceduralReviewSpawn(descriptor.reviewSpawnKey) : null;

    await levelManager.load("procedural");
    playerController.spawn(reviewSpawn?.spawn ?? levelManager.getSpawnPoint());
    applyCameraPose(
      descriptor.camYaw ?? reviewSpawn?.cameraYaw ?? null,
      descriptor.camPitch ?? reviewSpawn?.cameraPitch ?? null,
    );
    // Warm the Rapier query pipeline so first-tick raycasts are valid.
    physicsWorld.step();
    game.setupLevel();
    currentRun = cloneRun(descriptor);
    await finishSceneLoad();
  };

  const returnToMainMenu = async (): Promise<void> => {
    if (!levelLoaded) return;
    editorManager?.close();
    gameLoop.stop();
    game.teardownLevel();
    levelManager.unload();
    audioManager.stopMusic(1.5);
    levelLoaded = false;
    currentRun = null;
    restartInFlight = false;
  };

  const startSavedLevel = async (key: string): Promise<void> => {
    const data = LevelSaveStore.load(key);
    if (!data) {
      console.error(`[Kinema] Failed to load saved level "${key}"`);
      return;
    }
    await prepareSceneLoad();
    await levelManager.loadFromJSON(data);
    playerController.spawn(levelManager.getSpawnPoint());
    physicsWorld.step();
    game.setupCustomLevel();
    currentRun = { kind: "saved", key };
    await finishSceneLoad();
  };

  /** Load a saved level and open it in the editor, ready to change. */
  const startSavedLevelInEditor = async (key: string): Promise<void> => {
    await startSavedLevel(key);
    if (levelManager.isCustomLevel()) eventBus.emit("editor:toggle", undefined);
  };

  const startBlankLevelForEditor = async (): Promise<void> => {
    editorManager?.close();
    unloadCurrentRun();
    // A starter level: ground to build on and a Spawn piece, so Play works straight away.
    const blankLevel: import("@editor/LevelSerializer").LevelDataV2 = {
      version: 2,
      name: "Untitled",
      created: new Date().toISOString(),
      modified: new Date().toISOString(),
      spawnPoint: { position: [0, 0.4, 6] },
      spawnPoints: [{ tag: "player", position: [0, 0.4, 6] }],
      objects: [
        {
          id: "spawn-0",
          name: "Spawn 1",
          parentId: null,
          spawnTag: "player",
          source: { type: "brush", brush: "spawn" },
          transform: { position: [0, 0.4, 6], rotation: [0, 0, 0], scale: [1, 1, 1] },
          physics: { type: "static" },
        },
        {
          id: "floor-0",
          name: "Ground",
          parentId: null,
          source: { type: "primitive", primitive: "cube" },
          transform: {
            position: [0, -0.5, 0],
            rotation: [0, 0, 0],
            scale: [20, 1, 20],
          },
          physics: { type: "static" },
          material: {
            color: "#8bd448",
            roughness: 0.6,
            metalness: 0,
            emissive: "#000000",
            emissiveIntensity: 0,
            opacity: 1,
          },
        },
      ],
    };
    await levelManager.loadFromJSON(blankLevel);
    playerController.spawn(levelManager.getSpawnPoint());
    physicsWorld.step();
    game.setupCustomLevel();
    levelLoaded = true;
    currentRun = { kind: "editor-blank" };
    // Open the editor
    eventBus.emit("editor:toggle", undefined);
  };

  const startStation = async (key: string): Promise<void> => {
    await prepareSceneLoad();
    await levelManager.loadStation(key as import("@level/ShowcaseLayout").ShowcaseStationKey);
    playerController.spawn(levelManager.getSpawnPoint());
    physicsWorld.step();
    game.setupStation(key as import("@level/ShowcaseLayout").ShowcaseStationKey);
    currentRun = { kind: "station", key: key as import("@level/ShowcaseLayout").ShowcaseStationKey };
    await finishSceneLoad();
  };

  const restartCurrentRun = async (): Promise<void> => {
    // A level being built is restarted in place: reloading it would lose unsaved work.
    if (editorManager?.isPlayingFromEditor()) {
      editorManager.restartPlay();
      return;
    }
    if (restartInFlight || !currentRun) return;
    restartInFlight = true;
    try {
      const run = cloneRun(currentRun);
      if (run.kind === "procedural") {
        await startGame(run);
      } else if (run.kind === "station") {
        await startStation(run.key);
      } else if (run.kind === "saved") {
        await startSavedLevel(run.key);
      } else {
        await startBlankLevelForEditor();
      }
    } finally {
      restartInFlight = false;
    }
  };

  eventBus.on("run:restartRequested", () => {
    void restartCurrentRun();
  });
  // Launched straight into a level (no menu to return to): leaving the run reloads the front page.
  eventBus.on("run:exitRequested", () => {
    if (!hasMenu) window.location.assign(window.location.pathname);
  });

  // Expose debug API for automated testing (Playwright, etc.)
  // Gated behind DEV to tree-shake new Function() evaluator from production builds.
  if (import.meta.env.DEV) {
    const recordedEvents: { name: string; payload: unknown; time: number }[] = [];
    (window as unknown as Record<string, unknown>).__KINEMA__ = {
      /** Start recording the named bus events (payloads as JSON-safe copies) for automation. */
      recordEvents(names: (keyof EventMap)[]) {
        for (const name of names) {
          eventBus.on(name, (payload) => {
            let copy: unknown = null;
            try {
              copy = JSON.parse(JSON.stringify(payload ?? null));
            } catch {
              // Payloads holding live objects (e.g. a vehicle) are recorded by name only.
            }
            recordedEvents.push({ name, payload: copy, time: performance.now() });
          });
        }
      },
      /** Events recorded since `recordEvents`; `clear` empties the list after reading. */
      takeRecordedEvents(clear = true) {
        const events = [...recordedEvents];
        if (clear) recordedEvents.length = 0;
        return events;
      },
      /** Live scene/camera/renderer handles for look-dev tuning in the console. */
      get scene() {
        return renderer.scene;
      },
      get camera() {
        return renderer.camera;
      },
      get renderer() {
        return renderer.renderer;
      },
      /** Dynamic resolution multiplier currently applied (1 = full). */
      get dynamicResolutionScale() {
        return renderer.getDynamicResolutionScale();
      },
      get player() {
        const pos = playerController.position;
        const vel = playerController.body.linvel();
        return {
          position: { x: pos.x, y: pos.y, z: pos.z },
          velocity: { x: vel.x, y: vel.y, z: vel.z },
          isGrounded: playerController.isGrounded,
          state: playerController.fsm.current,
          verticalVelocity: playerController.verticalVelocity,
        };
      },
      /**
       * Press jump like a player would: the edge (jumpPressed) on the first frame only, with
       * the button held for `holdFrames` render frames. Bypasses InputManager, which needs
       * pointer lock. beginFrame() latches the edge until a fixedUpdate tick consumes it.
       */
      simulateJump(holdFrames = 10) {
        const jumpInput = {
          forward: false,
          backward: false,
          left: false,
          right: false,
          crouch: false,
          crouchPressed: false,
          jump: true,
          jumpPressed: true,
          interact: false,
          interactPressed: false,
          primary: false,
          primaryPressed: false,
          altitudeUp: false,
          altitudeDown: false,
          vehicleVertical: 0,
          moveX: 0,
          moveY: 0,
          sprint: false,
          mouseDeltaX: 0,
          mouseDeltaY: 0,
          mouseWheelDelta: 0,
        };
        game.testInputOverride = jumpInput;
        game.testInputFrames = holdFrames;
        requestAnimationFrame(() => {
          if (game.testInputOverride === jumpInput) game.testInputOverride = { ...jumpInput, jumpPressed: false };
        });
      },
      /** Set camera look angles for headless screenshot capture. */
      setCameraLook(pitch: number, yaw: number) {
        camera.snapToAngle(yaw, pitch);
      },
      listReviewSpawns() {
        return [...PROCEDURAL_REVIEW_SPAWN_ORDER];
      },
      teleportToReviewSpawn(key: string) {
        const reviewSpawn = resolveProceduralReviewSpawn(key);
        if (!reviewSpawn) return false;
        playerController.spawn(reviewSpawn.spawn);
        camera.snapToAngle(reviewSpawn.cameraYaw, reviewSpawn.cameraPitch);
        return true;
      },
      /** Simulate movement input for several frames (headless testing). */
      simulateMove(moveX: number, moveY: number, frames = 30) {
        const moveInput = {
          forward: moveY > 0,
          backward: moveY < 0,
          left: moveX < 0,
          right: moveX > 0,
          crouch: false,
          crouchPressed: false,
          jump: false,
          jumpPressed: false,
          interact: false,
          interactPressed: false,
          primary: false,
          primaryPressed: false,
          altitudeUp: false,
          altitudeDown: false,
          vehicleVertical: 0,
          moveX,
          moveY,
          sprint: false,
          mouseDeltaX: 0,
          mouseDeltaY: 0,
          mouseWheelDelta: 0,
        };
        game.testInputOverride = moveInput;
        game.testInputFrames = frames;
      },
      /** Hold any mix of inputs for `frames` render frames; fields left out stay released. */
      simulateInput(partial: Partial<InputState>, frames = 30) {
        game.testInputOverride = { ...NULL_INPUT, ...partial };
        game.testInputFrames = frames;
      },
      /** Simulate an interact hold: press on the first frames, then keep holding. */
      simulateHoldInteract(frames = 210) {
        const pressInput: InputState = {
          forward: false,
          backward: false,
          left: false,
          right: false,
          crouch: false,
          crouchPressed: false,
          jump: false,
          jumpPressed: false,
          interact: true,
          interactPressed: true,
          primary: false,
          primaryPressed: false,
          altitudeUp: false,
          altitudeDown: false,
          vehicleVertical: 0,
          moveX: 0,
          moveY: 0,
          sprint: false,
          mouseDeltaX: 0,
          mouseDeltaY: 0,
          mouseWheelDelta: 0,
        };
        const holdInput: InputState = {
          ...pressInput,
          interactPressed: false,
        };
        (game as unknown as { frameInput: InputState | null }).frameInput = pressInput;
        game.testInputOverride = holdInput;
        game.testInputFrames = Math.max(0, frames - 1);
      },
      clearSimulatedInput() {
        (game as unknown as { frameInput: InputState | null }).frameInput = null;
        game.testInputOverride = null;
        game.testInputFrames = 0;
      },
      listVehicles() {
        return vehicleManager.getVehicleIds();
      },
      getVehicleState(id: string) {
        const vehicle = vehicleManager.getVehicle(id);
        if (!vehicle) return null;
        const pos = vehicle.body.translation();
        const vel = vehicle.body.linvel();
        const debug = vehicle.getDebugState?.();
        return {
          id,
          active: vehicleManager.isActive() && vehicleManager.getVehicle(id) === vehicle,
          position: { x: pos.x, y: pos.y, z: pos.z },
          velocity: { x: vel.x, y: vel.y, z: vel.z },
          debug,
        };
      },
      enableVehicleSteeringDebug(
        id: string,
        options?: { capacity?: number; autoLog?: boolean; label?: string | null },
      ) {
        const vehicle = vehicleManager.getVehicle(id);
        return vehicle?.enableSteeringDebugTrace?.(options) ?? null;
      },
      disableVehicleSteeringDebug(id: string) {
        const vehicle = vehicleManager.getVehicle(id);
        return vehicle?.disableSteeringDebugTrace?.() ?? null;
      },
      clearVehicleSteeringDebug(id: string) {
        const vehicle = vehicleManager.getVehicle(id);
        vehicle?.clearSteeringDebugTrace?.();
        return vehicle?.getSteeringDebugTrace?.() ?? null;
      },
      getVehicleSteeringDebug(id: string) {
        const vehicle = vehicleManager.getVehicle(id);
        return vehicle?.getSteeringDebugTrace?.() ?? null;
      },
      dumpVehicleSteeringDebug(id: string) {
        const vehicle = vehicleManager.getVehicle(id);
        return vehicle?.dumpSteeringDebugTrace?.() ?? null;
      },
      getDynamicBodyState(name: string) {
        const entry = levelManager.getDynamicBodies().find((candidate) => candidate.mesh.name === name);
        if (!entry) return null;
        const pos = entry.body.translation();
        const vel = entry.body.linvel();
        return {
          name,
          position: { x: pos.x, y: pos.y, z: pos.z },
          velocity: { x: vel.x, y: vel.y, z: vel.z },
        };
      },
      getLevelObjectState(name: string) {
        const object =
          levelManager.getLevelObjects().find((candidate) => candidate.name === name) ??
          levelManager.getLevelObjects().flatMap((candidate) => {
            const found = candidate.getObjectByName(name);
            return found ? [found] : [];
          })[0] ??
          null;
        if (!object) return null;
        const bounds = new THREE.Box3().setFromObject(object);
        const size = bounds.getSize(new THREE.Vector3());
        const mesh = object as THREE.Mesh;
        const material = !("material" in mesh) ? null : Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        return {
          name,
          visible: object.visible,
          position: { x: object.position.x, y: object.position.y, z: object.position.z },
          size: { x: size.x, y: size.y, z: size.z },
          material: material
            ? {
                transparent: material.transparent,
                opacity: material.opacity,
                blending: material.blending,
                depthWrite: material.depthWrite,
                emissive:
                  "emissive" in material && material.emissive instanceof THREE.Color
                    ? `#${material.emissive.getHexString()}`
                    : null,
                emissiveIntensity:
                  "emissiveIntensity" in material && typeof material.emissiveIntensity === "number"
                    ? material.emissiveIntensity
                    : null,
              }
            : null,
        };
      },
      getGraphicsProfile() {
        return renderer.getDebugFlags().graphicsProfile;
      },
      getRendererDebugFlags() {
        return renderer.getDebugFlags();
      },
      setGraphicsProfile(profile: "performance" | "balanced" | "cinematic") {
        eventBus.emit("debug:graphicsProfile", { profile });
        return renderer.getDebugFlags().graphicsProfile;
      },
      forceVehicleTransform(id: string, position: { x: number; y: number; z: number }, yaw = 0) {
        const vehicle = vehicleManager.getVehicle(id);
        if (!vehicle) return false;
        vehicle.body.setTranslation({ x: position.x, y: position.y, z: position.z }, true);
        vehicle.body.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }, true);
        vehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        vehicle.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        return true;
      },
      forceVehicleVelocity(id: string, velocity: { x: number; y: number; z: number }) {
        const vehicle = vehicleManager.getVehicle(id);
        if (!vehicle) return false;
        vehicle.body.setLinvel({ x: velocity.x, y: velocity.y, z: velocity.z }, true);
        return true;
      },
      enterVehicle(id: string) {
        const vehicle = vehicleManager.getVehicle(id);
        if (!vehicle) return false;
        eventBus.emit("vehicle:enter", { vehicle });
        return true;
      },
      resetVehicle(id: string) {
        const vehicle = vehicleManager.getVehicle(id);
        if (!vehicle?.resetToSpawn) return false;
        vehicle.resetToSpawn();
        return true;
      },
      simulateVehicleInput(input: Partial<InputState>, frames = 30) {
        const vehicleInput: InputState = {
          forward: false,
          backward: false,
          left: false,
          right: false,
          crouch: false,
          crouchPressed: false,
          jump: false,
          jumpPressed: false,
          interact: false,
          interactPressed: false,
          primary: false,
          primaryPressed: false,
          altitudeUp: false,
          altitudeDown: false,
          vehicleVertical: 0,
          moveX: 0,
          moveY: 0,
          sprint: false,
          mouseDeltaX: 0,
          mouseDeltaY: 0,
          mouseWheelDelta: 0,
          ...input,
        };
        game.testInputOverride = vehicleInput;
        game.testInputFrames = frames;
      },
      get config() {
        return playerController.config;
      },
      getCollectibleCount() {
        return game.getCollectibleCount();
      },
      listInteractables() {
        return interactionManager.list();
      },
      getHealth() {
        return game.getHealthState();
      },
      listCollectibles() {
        return game.listRemainingCollectibles();
      },
      listCreatures() {
        return game.listCreatures();
      },
      getPortals() {
        return game.getPortalDebugState();
      },
      /** Level editor state for automation: null until the editor has been opened once. */
      getEditorState() {
        return editorManager?.getDebugState() ?? null;
      },
      /** Client coordinates of a world point, so automation can click on a piece. */
      worldToScreen(point: { x: number; y: number; z: number }) {
        const projected = new THREE.Vector3(point.x, point.y, point.z).project(renderer.camera);
        const rect = renderer.canvas.getBoundingClientRect();
        return {
          x: rect.left + ((projected.x + 1) / 2) * rect.width,
          y: rect.top + ((1 - projected.y) / 2) * rect.height,
        };
      },
      /** World-space pose of the gameplay camera (position and look direction). */
      getCameraPose() {
        const cam = renderer.camera;
        const forward = cam.getWorldDirection(new THREE.Vector3());
        return {
          position: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
          forward: { x: forward.x, y: forward.y, z: forward.z },
        };
      },
      forcePlayerVelocity(velocity: { x: number; y: number; z: number }) {
        playerController.body.setLinvel({ x: velocity.x, y: velocity.y, z: velocity.z }, true);
        return true;
      },
      listHazards() {
        return game.listHazards();
      },
      teleportToCollectible(id?: string) {
        return game.teleportPlayerToCollectible(id);
      },
      teleportToHazard(id?: string) {
        return game.teleportPlayerToHazard(id);
      },
      teleportPlayer(position: { x: number; y: number; z: number }) {
        return game.teleportPlayer(new THREE.Vector3(position.x, position.y, position.z));
      },
      forcePlayerPosition(position: { x: number; y: number; z: number }) {
        playerController.body.setTranslation({ x: position.x, y: position.y, z: position.z }, true);
        playerController.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        playerController.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        return true;
      },
      /** Wait for a condition on player state, polling at physics rate. */
      waitFor(predicate: string, timeoutMs = 5000): Promise<boolean> {
        const fn = new Function("p", `return ${predicate}`) as (p: any) => boolean;
        return new Promise((resolve) => {
          const deadline = Date.now() + timeoutMs;
          const check = () => {
            const pos = playerController.position;
            const vel = playerController.body.linvel();
            const p = {
              x: pos.x,
              y: pos.y,
              z: pos.z,
              vx: vel.x,
              vy: vel.y,
              vz: vel.z,
              isGrounded: playerController.isGrounded,
              state: playerController.fsm.current,
            };
            if (fn(p)) {
              resolve(true);
              return;
            }
            if (Date.now() > deadline) {
              resolve(false);
              return;
            }
            requestAnimationFrame(check);
          };
          check();
        });
      },
    };
  } // if (import.meta.env.DEV)

  // Check for ?station= query param to load a single station directly.
  const params = new URLSearchParams(window.location.search);
  const stationParam = params.get("station");
  const reviewSpawnParam = params.get("spawn");
  const registerUnload = (menuManager: import("@ui/menus/MenuManager").MenuManager | null): void => {
    window.addEventListener("beforeunload", () => {
      gameLoop.stop();
      game.dispose();
      menuManager?.dispose();
    });
  };
  if (stationParam && isShowcaseStationKey(stationParam)) {
    await startStation(stationParam);
    gameLoop.start();
    registerUnload(null);
    console.log(`[Kinema] Station "${stationParam}" started directly`);
  } else if (reviewSpawnParam) {
    await startGame(getProceduralRunFromLocation());
    gameLoop.start();
    registerUnload(null);
    console.log(`[Kinema] Procedural level started at review spawn "${reviewSpawnParam}"`);
  } else {
    hasMenu = true;
    const menuManager = new MenuManager(
      eventBus,
      gameLoop,
      renderer,
      settings,
      inputManager,
      camera,
      audioManager,
      startGame,
      startSavedLevel,
      startStation,
      returnToMainMenu,
      startBlankLevelForEditor,
      startSavedLevelInEditor,
    );
    menuManager.showMainMenu();
    registerUnload(menuManager);

    console.log("[Kinema] Game started");
  }
}

bootstrap().catch((err) => {
  console.error("[Kinema] Fatal bootstrap error:", err);
  showBootstrapError(err);
});
