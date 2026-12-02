import * as THREE from "three";

/**
 * Shared "toy-box" art style: a candy palette, a bevelled-tile texture pair, box-projected
 * UVs that keep tiles square on any mesh size, and a glossy-plastic material factory.
 *
 * One 512px albedo + normal pair serves every tiled surface (tinted by material colour),
 * so the whole showcase costs ~2 MB of texture memory instead of one 2048px canvas per floor.
 */
export const TOY_PALETTE = {
  cream: 0xfff3df,
  coral: 0xff6f61,
  sunny: 0xffc93c,
  lemon: 0xffe066,
  tangerine: 0xff9548,
  mint: 0x3ccf9c,
  lime: 0x8bd448,
  teal: 0x2ec4c6,
  aqua: 0x46d6e8,
  sky: 0x4aa8ff,
  lilac: 0xa58bff,
  grape: 0x8a6cf0,
  bubblegum: 0xff7ab8,
  berry: 0xf2557a,
  peach: 0xffb38a,
  rock: 0x8c78d8,
  charcoal: 0x2b2f3a,
  white: 0xf7f8fb,
} as const;

const TEXTURE_SIZE = 512;
/** The texture holds a 2x2 block of tiles. */
const TILES_PER_TEXTURE = 2;

interface ToyTileTextures {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

let tileTextures: ToyTileTextures | null = null;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Signed distance from (px, py) to a rounded rectangle centred at the origin. */
function roundedRectDistance(px: number, py: number, halfW: number, halfH: number, radius: number): number {
  const qx = Math.abs(px) - halfW + radius;
  const qy = Math.abs(py) - halfH + radius;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return outside + Math.min(Math.max(qx, qy), 0) - radius;
}

/** Tile height in [0, 1]: 0 in the grout, rising over the bevel to 1 on the tile face. */
function tileHeight(x: number, y: number): number {
  const tile = TEXTURE_SIZE / TILES_PER_TEXTURE;
  const lx = (((x % tile) + tile) % tile) - tile / 2;
  const ly = (((y % tile) + tile) % tile) - tile / 2;
  const grout = 7;
  const bevel = 22;
  const d = roundedRectDistance(lx, ly, tile / 2 - grout, tile / 2 - grout, 34);
  return smoothstep(0, bevel, -d);
}

function createTileTextures(): ToyTileTextures {
  const size = TEXTURE_SIZE;
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) heights[y * size + x] = tileHeight(x + 0.5, y + 0.5);
  }

  const albedoCanvas = document.createElement("canvas");
  const normalCanvas = document.createElement("canvas");
  albedoCanvas.width = albedoCanvas.height = normalCanvas.width = normalCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext("2d");
  const normalCtx = normalCanvas.getContext("2d");
  if (!albedoCtx || !normalCtx) {
    return { map: new THREE.CanvasTexture(albedoCanvas), normalMap: new THREE.CanvasTexture(normalCanvas) };
  }
  const albedo = albedoCtx.createImageData(size, size);
  const normal = normalCtx.createImageData(size, size);
  const tile = size / TILES_PER_TEXTURE;
  const strength = 2.4;
  const at = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const h = heights[y * size + x];
      // Slight per-tile value variation so repeats don't read as a perfect grid.
      const tileIndex = Math.floor(x / tile) + Math.floor(y / tile) * TILES_PER_TEXTURE;
      const variation = [1, 0.965, 0.975, 0.99][tileIndex % 4];
      const value = (0.74 + 0.26 * h) * variation;
      albedo.data[i] = albedo.data[i + 1] = albedo.data[i + 2] = Math.round(255 * value);
      albedo.data[i + 3] = 255;

      // Canvas rows grow downward while UV v grows upward (flipY), hence the sign on ny.
      const dhdx = (at(x + 1, y) - at(x - 1, y)) * 0.5;
      const dhdy = (at(x, y + 1) - at(x, y - 1)) * 0.5;
      const nx = -dhdx * strength;
      const ny = dhdy * strength;
      const len = Math.hypot(nx, ny, 1);
      normal.data[i] = Math.round((nx / len) * 127.5 + 127.5);
      normal.data[i + 1] = Math.round((ny / len) * 127.5 + 127.5);
      normal.data[i + 2] = Math.round((1 / len) * 127.5 + 127.5);
      normal.data[i + 3] = 255;
    }
  }
  albedoCtx.putImageData(albedo, 0, 0);
  normalCtx.putImageData(normal, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.colorSpace = THREE.NoColorSpace;
  for (const texture of [map, normalMap]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
  }
  return { map, normalMap };
}

/** Shared tile textures (created on first use, reused by every toy material). */
export function getToyTileTextures(maxAnisotropy = 1): ToyTileTextures {
  if (!tileTextures) tileTextures = createTileTextures();
  tileTextures.map.anisotropy = tileTextures.normalMap.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  return tileTextures;
}

/**
 * Rewrite a geometry's UVs as a box projection in object space so a tile texture lands
 * at `tileSize` metres per tile on every face, whatever the mesh dimensions.
 */
export function applyBoxProjectedUVs(geometry: THREE.BufferGeometry, tileSize: number): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  let normal = geometry.getAttribute("normal");
  if (!normal) {
    geometry.computeVertexNormals();
    normal = geometry.getAttribute("normal");
  }
  const scale = 1 / (tileSize * TILES_PER_TEXTURE);
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    let u: number;
    let v: number;
    if (ny >= nx && ny >= nz) {
      u = x;
      v = -z;
    } else if (nx >= nz) {
      u = z;
      v = y;
    } else {
      u = x;
      v = y;
    }
    uvs[i * 2] = u * scale;
    uvs[i * 2 + 1] = v * scale;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

export interface ToyMaterialOptions {
  /** Use the shared bevelled-tile textures (pair with applyBoxProjectedUVs). */
  tiled?: boolean;
  roughness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  maxAnisotropy?: number;
}

/** Glossy painted-plastic material. Cheap (no clearcoat/transmission), reads well under the toybox sky. */
export function createToyMaterial(color: number, options: ToyMaterialOptions = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: options.roughness ?? 0.42,
    metalness: 0,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 1,
  });
  if (options.tiled) {
    const { map, normalMap } = getToyTileTextures(options.maxAnisotropy);
    material.map = map;
    material.normalMap = normalMap;
    material.normalScale.set(1, 1);
  }
  return material;
}
