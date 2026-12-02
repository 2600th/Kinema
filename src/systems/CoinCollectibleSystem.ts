import type { PlayerController } from "@character/PlayerController";
import type { EventBus } from "@core/EventBus";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import { type CoinPlacement, getProceduralCoinPlacements } from "@level/CoinLayout";
import type { ShowcaseStationKey } from "@level/ShowcaseLayout";
import { createCoinBodyGeometry, createCoinTrimGeometry } from "@level/style/coinModel";
import type { VehicleManager } from "@vehicle/VehicleManager";
import * as THREE from "three";

interface PoppingCoin {
  mesh: THREE.Group;
  startY: number;
  time: number;
}

/** Scale/rise curve of the pickup pop for normalized time t in [0, 1]. */
export function coinPopCurve(t: number): { scale: number; rise: number } {
  const clamped = Math.min(1, Math.max(0, t));
  const swell = clamped < 0.35 ? clamped / 0.35 : 1;
  const shrink = clamped < 0.35 ? 1 : 1 - (clamped - 0.35) / 0.65;
  const scale = (1 + (COIN_POP_PEAK_SCALE - 1) * Math.sin((swell * Math.PI) / 2)) * shrink * shrink;
  const rise = COIN_POP_RISE * (1 - (1 - clamped) ** 3);
  return { scale, rise };
}

interface CoinEntry {
  id: string;
  station: ShowcaseStationKey;
  value: number;
  basePosition: THREE.Vector3;
  mesh: THREE.Group;
  bobPhase: number;
  bobTime: number;
}

export interface CoinDebugEntry {
  id: string;
  station: ShowcaseStationKey;
  value: number;
  position: { x: number; y: number; z: number };
}

const COIN_PICKUP_RADIUS = 1.15;
const COIN_BOB_AMPLITUDE = 0.14;
const COIN_BOB_FREQUENCY = 2.75;
const COIN_SPIN_SPEED = Math.PI * 1.8;
/** Collected coins pop up, swell, spin fast and shrink away instead of vanishing. */
const COIN_POP_SECONDS = 0.32;
const COIN_POP_RISE = 0.9;
const COIN_POP_PEAK_SCALE = 1.5;

const _eventPosition = new THREE.Vector3();
const _playerPos = new THREE.Vector3();
const _noRaycast: THREE.Object3D["raycast"] = () => {};

export class CoinCollectibleSystem implements RuntimeSystem {
  readonly id = "coin-collectibles";

  private readonly coinBodyGeometry = createCoinBodyGeometry();
  private readonly rimGeometry = createCoinTrimGeometry();
  // Toy gold: part metal so the face keeps its warm colour under a blue sky, with a clear
  // coat that throws a sharp sun highlight across the domed faces as the coin spins.
  private readonly coinBodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffbf1f,
    emissive: 0x8a4600,
    emissiveIntensity: 0.4,
    metalness: 0.55,
    roughness: 0.32,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
  });
  private readonly rimMaterial = new THREE.MeshStandardMaterial({
    color: 0xffe9a8,
    emissive: 0xc07a00,
    emissiveIntensity: 0.5,
    metalness: 0.5,
    roughness: 0.22,
  });

  private coins: CoinEntry[] = [];
  private popping: PoppingCoin[] = [];
  private collectedCount = 0;
  private totalValue = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly eventBus: EventBus,
    private readonly playerController: Pick<PlayerController, "isActive" | "position">,
    private readonly vehicleManager: Pick<VehicleManager, "isActive">,
  ) {}

  setupLevel(): void {
    this.spawnCoins(getProceduralCoinPlacements());
  }

  setupStation(key: ShowcaseStationKey): void {
    this.spawnCoins(getProceduralCoinPlacements(key));
  }

  setupCustomLevel(): void {
    this.resetCoins();
  }

  teardownLevel(): void {
    this.resetCoins();
  }

  fixedUpdate(_dt: number): void {
    if (!this.playerController.isActive || this.vehicleManager.isActive()) {
      return;
    }

    _playerPos.copy(this.playerController.position);

    for (let index = 0; index < this.coins.length; index++) {
      const coin = this.coins[index];
      if (_playerPos.distanceToSquared(coin.mesh.position) > COIN_PICKUP_RADIUS * COIN_PICKUP_RADIUS) {
        continue;
      }

      this.collectCoin(index);
      index--;
    }
  }

  update(dt: number, _alpha: number): void {
    for (const coin of this.coins) {
      coin.bobTime += dt;
      coin.mesh.rotation.y += dt * COIN_SPIN_SPEED;
      coin.mesh.position.y =
        coin.basePosition.y + Math.sin(coin.bobTime * COIN_BOB_FREQUENCY + coin.bobPhase) * COIN_BOB_AMPLITUDE;
    }
    for (let index = this.popping.length - 1; index >= 0; index--) {
      const pop = this.popping[index];
      pop.time += dt;
      const t = pop.time / COIN_POP_SECONDS;
      if (t >= 1) {
        this.scene.remove(pop.mesh);
        this.popping.splice(index, 1);
        continue;
      }
      const { scale, rise } = coinPopCurve(t);
      pop.mesh.scale.setScalar(scale);
      pop.mesh.position.y = pop.startY + rise;
      pop.mesh.rotation.y += dt * COIN_SPIN_SPEED * 4;
    }
  }

  getCollectedCount(): number {
    return this.collectedCount;
  }

  /** Value of every coin the level started with. */
  getTotalValue(): number {
    return this.totalValue;
  }

  listRemainingCoins(): CoinDebugEntry[] {
    return this.coins.map((coin) => ({
      id: coin.id,
      station: coin.station,
      value: coin.value,
      position: {
        x: coin.basePosition.x,
        y: coin.basePosition.y,
        z: coin.basePosition.z,
      },
    }));
  }

  getTeleportTarget(id?: string): THREE.Vector3 | null {
    const coin = id ? this.coins.find((entry) => entry.id === id) : this.coins[0];
    if (!coin) {
      return null;
    }

    return coin.basePosition.clone();
  }

  dispose(): void {
    this.clearCoinMeshes();
    this.coinBodyGeometry.dispose();
    this.rimGeometry.dispose();
    this.coinBodyMaterial.dispose();
    this.rimMaterial.dispose();
  }

  private spawnCoins(placements: CoinPlacement[]): void {
    this.clearCoinMeshes();
    this.collectedCount = 0;
    this.totalValue = 0;

    for (let index = 0; index < placements.length; index++) {
      const placement = placements[index];
      const mesh = this.createCoinMesh(index);
      mesh.position.copy(placement.position);
      this.scene.add(mesh);
      this.totalValue += placement.value;
      this.coins.push({
        id: placement.id,
        station: placement.station,
        value: placement.value,
        basePosition: placement.position.clone(),
        mesh,
        bobPhase: index * 0.43,
        bobTime: index * 0.11,
      });
    }

    this.eventBus.emit("collectible:changed", { count: 0 });
  }

  private collectCoin(index: number): void {
    const [coin] = this.coins.splice(index, 1);
    if (!coin) {
      return;
    }

    coin.mesh.getWorldPosition(_eventPosition);
    this.popping.push({ mesh: coin.mesh, startY: coin.mesh.position.y, time: 0 });
    this.collectedCount += coin.value;
    this.eventBus.emit("collectible:changed", { count: this.collectedCount });
    this.eventBus.emit("collectible:collected", {
      id: coin.id,
      position: _eventPosition.clone(),
      count: this.collectedCount,
      value: coin.value,
    });
  }

  private resetCoins(): void {
    this.clearCoinMeshes();
    this.collectedCount = 0;
    this.eventBus.emit("collectible:changed", { count: 0 });
  }

  private clearCoinMeshes(): void {
    for (const coin of this.coins) {
      this.scene.remove(coin.mesh);
    }
    for (const pop of this.popping) {
      this.scene.remove(pop.mesh);
    }
    this.coins.length = 0;
    this.popping.length = 0;
  }

  private createCoinMesh(index: number): THREE.Group {
    const root = new THREE.Group();
    root.name = `CoinCollectible_${index + 1}`;

    const body = new THREE.Mesh(this.coinBodyGeometry, this.coinBodyMaterial);
    body.rotation.z = Math.PI * 0.5;
    body.castShadow = true;
    body.receiveShadow = false;
    body.raycast = _noRaycast;
    root.add(body);

    const rim = new THREE.Mesh(this.rimGeometry, this.rimMaterial);
    rim.rotation.z = Math.PI * 0.5;
    rim.castShadow = false;
    rim.receiveShadow = false;
    rim.raycast = _noRaycast;
    root.add(rim);

    return root;
  }
}
