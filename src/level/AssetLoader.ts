import * as THREE from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import type { WebGPURenderer } from "three/webgpu";

/**
 * GLTF/GLB loader with caching.
 * Configures meshopt, DRACO and KTX2 decoders so compressed assets work out of the box.
 * Decoders are self-hosted: three r187 resolves its bundled DRACO/Basis binaries via
 * import.meta.url, so nothing is fetched from a third-party CDN.
 */
export class AssetLoader {
  private static sharedRenderer: THREE.WebGLRenderer | WebGPURenderer | undefined;

  /** Store a renderer reference so all future AssetLoader instances auto-detect KTX2 support. */
  static initRendererSupport(renderer: THREE.WebGLRenderer | WebGPURenderer): void {
    AssetLoader.sharedRenderer = renderer;
  }

  private loader: GLTFLoader;
  private dracoLoader: DRACOLoader;
  private ktx2Loader: KTX2Loader;
  private cache = new Map<string, GLTF>();
  private sessionOnly = new Set<string>();

  constructor(renderer?: THREE.WebGLRenderer | WebGPURenderer) {
    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);

    this.dracoLoader = new DRACOLoader();
    this.loader.setDRACOLoader(this.dracoLoader);

    this.ktx2Loader = new KTX2Loader();
    const effectiveRenderer = renderer ?? AssetLoader.sharedRenderer;
    if (effectiveRenderer) {
      this.ktx2Loader.detectSupport(effectiveRenderer);
    }
    this.loader.setKTX2Loader(this.ktx2Loader);
  }

  /** Load a GLTF/GLB file. Returns cached result (with cloned scene) if available. */
  async load(url: string): Promise<GLTF> {
    const cached = this.cache.get(url);
    if (cached) return { ...cached, scene: skeletonClone(cached.scene) as THREE.Group };

    const gltf = await this.loader.loadAsync(url);
    this.cache.set(url, gltf);
    // Return a clone even on first load to protect the cache from mutation
    return { ...gltf, scene: skeletonClone(gltf.scene) as THREE.Group };
  }

  /**
   * Register a pre-loaded GLTF under a canonical path so it can be retrieved by load().
   * Such a model came from a file the user picked and cannot be fetched again, so it stays
   * cached until clearAll().
   */
  put(url: string, gltf: GLTF): void {
    this.cache.set(url, gltf);
    this.sessionOnly.add(url);
  }

  /** Clear a specific entry from the cache, disposing GPU resources. */
  evict(url: string): void {
    if (this.sessionOnly.has(url)) return;
    const gltf = this.cache.get(url);
    if (gltf) {
      gltf.scene.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const mat = child.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => {
              this.disposeMaterialTextures(m);
              m.dispose();
            });
          } else {
            this.disposeMaterialTextures(mat);
            mat.dispose();
          }
        }
      });
    }
    this.cache.delete(url);
  }

  /** Clear all cached assets, disposing GPU resources. */
  clearAll(): void {
    for (const gltf of this.cache.values()) {
      gltf.scene.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const mat = child.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => {
              this.disposeMaterialTextures(m);
              m.dispose();
            });
          } else {
            this.disposeMaterialTextures(mat);
            mat.dispose();
          }
        }
      });
    }
    this.cache.clear();
    this.sessionOnly.clear();
  }

  /** Configure KTX2 transcoder with the active renderer for optimal format selection. */
  detectKTX2Support(renderer: THREE.WebGLRenderer): void {
    this.ktx2Loader.detectSupport(renderer);
  }

  private disposeMaterialTextures(material: THREE.Material): void {
    const mat = material as THREE.MeshStandardMaterial;
    mat.map?.dispose();
    mat.normalMap?.dispose();
    mat.roughnessMap?.dispose();
    mat.metalnessMap?.dispose();
    mat.aoMap?.dispose();
    mat.emissiveMap?.dispose();
    mat.displacementMap?.dispose();
    mat.alphaMap?.dispose();
    mat.envMap?.dispose();
    mat.lightMap?.dispose();
    mat.bumpMap?.dispose();
  }

  /** Dispose loaders and free decoder resources. */
  dispose(): void {
    this.clearAll();
    this.dracoLoader.dispose();
    this.ktx2Loader.dispose();
  }
}
