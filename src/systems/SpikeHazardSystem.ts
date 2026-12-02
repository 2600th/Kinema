import type { PlayerController } from "@character/PlayerController";
import type { RuntimeSystem } from "@core/RuntimeSystem";
import { SPIKES_FOOTPRINT } from "@editor/brushes/gameplayBrushes";
import type { LevelMarkerSource } from "@level/LevelManager";
import type { ShowcaseStationKey } from "@level/ShowcaseLayout";
import { getProceduralSpikePlacements, type SpikePlacement } from "@level/SpikeLayout";
import { createSpikeStripModel } from "@level/style/spikeModel";
import type { PlayerHealthSystem } from "@systems/PlayerHealthSystem";
import type { VehicleManager } from "@vehicle/VehicleManager";
import * as THREE from "three";

interface SpikeParticleState {
  sprite: THREE.Sprite;
  baseX: number;
  baseY: number;
  baseZ: number;
  driftRadius: number;
  driftSpeed: number;
  riseSpeed: number;
  heightRange: number;
  scale: number;
  phase: number;
}

interface SpikeHazardEntry {
  id: string;
  station: SpikePlacement["station"];
  position: THREE.Vector3;
  size: THREE.Vector3;
  rotationY: number;
  mesh: THREE.Group;
  /** The spikes themselves, which swell and settle with the hazard's pulse. */
  spikes: THREE.Object3D;
  particles: SpikeParticleState[];
  pulseOffset: number;
}

export interface HazardDebugEntry {
  id: string;
  station: SpikePlacement["station"];
  position: { x: number; y: number; z: number };
}

const _footPos = new THREE.Vector3();
const _localFootPos = new THREE.Vector3();
const _noRaycast: THREE.Object3D["raycast"] = () => {};

function createSpikeParticleTexture(): THREE.CanvasTexture {
  if (typeof document === "undefined") {
    const data = new Uint8Array([255, 255, 255, 255]);
    const fallback = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    fallback.needsUpdate = true;
    return fallback as unknown as THREE.CanvasTexture;
  }

  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  const half = size * 0.5;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.28, "rgba(255,255,255,0.78)");
  gradient.addColorStop(0.7, "rgba(255,255,255,0.18)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export class SpikeHazardSystem implements RuntimeSystem {
  readonly id = "spike-hazards";

  private readonly particleTexture = createSpikeParticleTexture();
  private readonly particleColor = new THREE.Color();
  private hazards: SpikeHazardEntry[] = [];
  private animationTime = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly playerController: Pick<PlayerController, "isActive" | "groundPosition">,
    private readonly vehicleManager: Pick<VehicleManager, "isActive">,
    private readonly healthSystem: Pick<PlayerHealthSystem, "applySpikeDamage" | "isInvulnerable">,
    private readonly markers: LevelMarkerSource,
  ) {}

  setupLevel(): void {
    this.spawnHazards(getProceduralSpikePlacements());
  }

  /** A custom level has a hazard on each Spikes piece; scaling the piece widens the hazard. */
  setupCustomLevel(): void {
    this.spawnHazards(
      this.markers.getMarkers("spikes").map((marker, index) => ({
        id: `custom-spikes-${index + 1}`,
        station: "custom",
        position: marker.position.clone().setY(marker.position.y + 0.06),
        size: new THREE.Vector3(
          SPIKES_FOOTPRINT.x * Math.abs(marker.scale.x),
          1.2,
          SPIKES_FOOTPRINT.z * Math.abs(marker.scale.z),
        ),
        rotationY: marker.rotationY,
        accentColor: 0xff7a38,
      })),
    );
  }

  setupStation(key: ShowcaseStationKey): void {
    this.spawnHazards(getProceduralSpikePlacements(key));
  }

  teardownLevel(): void {
    this.clearHazards();
  }

  fixedUpdate(_dt: number): void {
    if (!this.playerController.isActive || this.vehicleManager.isActive() || this.healthSystem.isInvulnerable()) {
      return;
    }

    _footPos.copy(this.playerController.groundPosition);

    for (const hazard of this.hazards) {
      _localFootPos.copy(_footPos).sub(hazard.position);
      _localFootPos.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -hazard.rotationY);

      const halfX = hazard.size.x * 0.5;
      const halfY = hazard.size.y * 0.5;
      const halfZ = hazard.size.z * 0.5;
      if (Math.abs(_localFootPos.x) > halfX || Math.abs(_localFootPos.y) > halfY || Math.abs(_localFootPos.z) > halfZ) {
        continue;
      }

      this.healthSystem.applySpikeDamage(_footPos);
      return;
    }
  }

  update(dt: number, _alpha: number): void {
    this.animationTime += dt;

    for (const hazard of this.hazards) {
      const pulse = 0.72 + 0.28 * Math.sin(this.animationTime * 2.4 + hazard.pulseOffset);
      hazard.spikes.scale.y = 0.9 + pulse * 0.1;

      for (const particle of hazard.particles) {
        const t = this.animationTime * particle.driftSpeed + particle.phase;
        const riseT = (this.animationTime * particle.riseSpeed + particle.phase * 0.19) % 1;
        const fade = Math.sin(riseT * Math.PI);
        const bob = Math.sin(t * 1.7) * 0.035;
        particle.sprite.position.set(
          particle.baseX + Math.cos(t) * particle.driftRadius,
          particle.baseY + riseT * particle.heightRange + bob,
          particle.baseZ + Math.sin(t * 1.1) * particle.driftRadius * 0.7,
        );
        const material = particle.sprite.material as THREE.SpriteMaterial;
        material.opacity = (0.1 + pulse * 0.14) * fade;
        const scale = particle.scale * (0.72 + fade * 0.58 + pulse * 0.08);
        particle.sprite.scale.setScalar(scale);
      }
    }
  }

  listHazards(): HazardDebugEntry[] {
    return this.hazards.map((hazard) => ({
      id: hazard.id,
      station: hazard.station,
      position: {
        x: hazard.position.x,
        y: hazard.position.y,
        z: hazard.position.z,
      },
    }));
  }

  getTeleportTarget(id?: string): THREE.Vector3 | null {
    const hazard = id ? this.hazards.find((entry) => entry.id === id) : this.hazards[0];
    return hazard ? hazard.position.clone() : null;
  }

  dispose(): void {
    this.clearHazards();
    this.particleTexture.dispose();
  }

  private spawnHazards(placements: SpikePlacement[]): void {
    this.clearHazards();
    this.animationTime = 0;

    for (const placement of placements) {
      const visual = this.createHazardMesh(placement);
      visual.mesh.position.copy(placement.position);
      visual.mesh.rotation.y = placement.rotationY;
      this.scene.add(visual.mesh);
      this.hazards.push({
        id: placement.id,
        station: placement.station,
        position: placement.position.clone(),
        size: placement.size.clone(),
        rotationY: placement.rotationY,
        mesh: visual.mesh,
        spikes: visual.spikes,
        particles: visual.particles,
        pulseOffset: Math.random() * Math.PI * 2,
      });
    }
  }

  private clearHazards(): void {
    for (const hazard of this.hazards) {
      this.scene.remove(hazard.mesh);
      // The strip's materials are shared between strips; its geometry and its motes are its own.
      hazard.mesh.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.dispose();
        if (child instanceof THREE.Sprite) child.material.dispose();
      });
    }
    this.hazards.length = 0;
  }

  private createHazardMesh(placement: SpikePlacement): {
    mesh: THREE.Group;
    spikes: THREE.Object3D;
    particles: SpikeParticleState[];
  } {
    const root = new THREE.Group();
    root.name = `SpikeHazard_${placement.id}`;

    const model = createSpikeStripModel(placement.size.x, placement.size.z, placement.accentColor);
    model.traverse((child) => {
      child.raycast = _noRaycast;
    });
    root.add(model);
    const spikes = model.getObjectByName("Spikes") ?? model;

    const particles: SpikeParticleState[] = [];
    const particleCount = Math.max(7, Math.min(14, Math.round((placement.size.x + placement.size.z) * 0.8)));
    this.particleColor.setHex(placement.accentColor);
    for (let index = 0; index < particleCount; index += 1) {
      const material = new THREE.SpriteMaterial({
        map: this.particleTexture,
        color: this.particleColor,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(material);
      sprite.raycast = _noRaycast;
      const baseX = (Math.random() - 0.5) * Math.max(placement.size.x - 0.55, 0.5);
      const baseZ = (Math.random() - 0.5) * Math.max(placement.size.z - 0.55, 0.5);
      const baseY = 0.16 + Math.random() * 0.14;
      const scale = 0.08 + Math.random() * 0.08;
      sprite.scale.setScalar(scale);
      sprite.position.set(baseX, baseY, baseZ);
      root.add(sprite);
      particles.push({
        sprite,
        baseX,
        baseY,
        baseZ,
        driftRadius: 0.03 + Math.random() * 0.08,
        driftSpeed: 0.9 + Math.random() * 0.9,
        riseSpeed: 0.35 + Math.random() * 0.45,
        heightRange: 0.34 + Math.random() * 0.34,
        scale,
        phase: Math.random() * Math.PI * 2,
      });
    }

    return { mesh: root, spikes, particles };
  }
}
