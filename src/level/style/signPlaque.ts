import * as THREE from "three";
import { cameraProjectionMatrix, positionView, smoothstep, vec4 } from "three/tsl";
import { SpriteNodeMaterial } from "three/webgpu";

/**
 * World signs: a white toy plaque on a coral ledge with a title and up to a few lines under
 * it, always turned to the camera.
 *
 * The plaque is painted at the proportions it has in the world, so letters are never
 * stretched to fit, and the texture carries mipmaps so a sign read from across the level is
 * as clean as one read up close.
 *
 * A plaque that turns to the camera swings its ends through whatever stands beside it (a
 * gate it hangs in, the rope it points at), so it is depth-tested as if it stood a little
 * nearer the camera: things within its own footprint cannot cut it, while a wall or an
 * island in front still hides it. It also fades out before the camera can pass through it.
 */

const SIGN_FONT_DISPLAY = '"Fredoka Variable", "Arial Rounded MT Bold", "Segoe UI", sans-serif';
const SIGN_FONT_BODY = '"Nunito Variable", "Segoe UI", Arial, sans-serif';
export const SIGN_TITLE_FONT = `700 92px ${SIGN_FONT_DISPLAY}`;
export const SIGN_BODY_FONT = `800 54px ${SIGN_FONT_BODY}`;

const TITLE_LINE = 98;
const BODY_LINE = 66;
const PAD_X = 64;
const PAD_Y = 36;
const LEDGE = 14;
/** Clear space around the plaque for its drop shadow. */
const MARGIN = 44;
const MARGIN_BOTTOM = LEDGE + 62;
/** Texture pixels per layout pixel, and the widest texture a sign may use. */
const RESOLUTION = 1.25;
/** Depth pull as a share of the plaque's width, and its cap in metres. */
const DEPTH_PULL = 0.3;
const DEPTH_PULL_MAX = 2.2;
/** A plaque starts to fade at this many widths from the camera and is gone at half of it. */
const NEAR_FADE = 0.9;
const MAX_TEXTURE_WIDTH = 2048;
/** Layout height of a title with one line under it; `height` is the plaque height for that case. */
const TWO_LINE_HEIGHT = PAD_Y * 2 + TITLE_LINE + BODY_LINE;

const INK = "#1c2748";
const TEAL = "#087f92";
const LEDGE_COLOR = "#d93b48";
const SHADOW_RGB = [28, 39, 72] as const;

const textures = new Map<string, THREE.DataTexture>();

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function paintPlaque(lines: string[], panelW: number, panelH: number): THREE.DataTexture | null {
  const layoutW = panelW + MARGIN * 2;
  const layoutH = MARGIN + panelH + MARGIN_BOTTOM;
  const resolution = Math.min(RESOLUTION, MAX_TEXTURE_WIDTH / layoutW);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(layoutW * resolution);
  canvas.height = Math.round(layoutH * resolution);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(canvas.width / layoutW, canvas.height / layoutH);

  // Coral ledge with a soft shadow, then the white face.
  ctx.save();
  roundedRect(ctx, MARGIN, MARGIN + LEDGE, panelW, panelH, 64);
  ctx.shadowColor = `rgba(${SHADOW_RGB.join(", ")}, 0.28)`;
  ctx.shadowBlur = 30 * resolution;
  ctx.shadowOffsetY = 16 * resolution;
  ctx.fillStyle = LEDGE_COLOR;
  ctx.fill();
  ctx.restore();
  roundedRect(ctx, MARGIN, MARGIN, panelW, panelH, 64);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  // Text: shrink every line together if the longest one would not fit.
  const [title = "", ...body] = lines;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = SIGN_TITLE_FONT;
  let widest = ctx.measureText(title).width;
  ctx.font = SIGN_BODY_FONT;
  for (const line of body) widest = Math.max(widest, ctx.measureText(line).width);
  const fit = Math.min(1, (panelW - PAD_X * 2) / Math.max(1, widest));

  ctx.save();
  ctx.translate(MARGIN + panelW / 2, MARGIN + panelH / 2);
  ctx.scale(fit, fit);
  const top = -(TITLE_LINE + BODY_LINE * body.length) / 2;
  ctx.font = SIGN_TITLE_FONT;
  ctx.fillStyle = INK;
  ctx.fillText(title, 0, top + TITLE_LINE / 2 + 2);
  ctx.font = SIGN_BODY_FONT;
  ctx.fillStyle = TEAL;
  body.forEach((line, index) => {
    ctx.fillText(line, 0, top + TITLE_LINE + BODY_LINE * (index + 0.5));
  });
  ctx.restore();

  // Empty pixels come back black. Give them the shadow's colour (still fully transparent) so
  // smaller mip levels do not smear a dark line around the plaque, and flip the rows into the
  // bottom-up order a data texture expects.
  const { width, height } = canvas;
  const source = ctx.getImageData(0, 0, width, height).data;
  const pixels = new Uint8Array(source.length);
  for (let y = 0; y < height; y++) {
    const from = (height - 1 - y) * width * 4;
    const to = y * width * 4;
    for (let x = 0; x < width * 4; x += 4) {
      const faint = source[from + x + 3] < 8;
      pixels[to + x] = faint ? SHADOW_RGB[0] : source[from + x];
      pixels[to + x + 1] = faint ? SHADOW_RGB[1] : source[from + x + 1];
      pixels[to + x + 2] = faint ? SHADOW_RGB[2] : source[from + x + 2];
      pixels[to + x + 3] = source[from + x + 3];
    }
  }

  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function createSignMaterial(width: number): SpriteNodeMaterial {
  const material = new SpriteNodeMaterial({ depthTest: true, depthWrite: false, transparent: true });
  const viewZ = positionView.z;
  // Same place on screen, but the depth of a point `pull` metres nearer (never past halfway
  // to the camera, so a close plaque stays in front of the near plane).
  const pull = Math.min(width * DEPTH_PULL, DEPTH_PULL_MAX);
  const clip = cameraProjectionMatrix.mul(vec4(positionView, 1));
  const nearer = cameraProjectionMatrix.mul(vec4(positionView.xy, viewZ.add(pull).min(viewZ.mul(0.5)), 1));
  material.vertexNode = vec4(clip.xy, nearer.z.div(nearer.w).mul(clip.w), clip.w);
  material.opacityNode = smoothstep(width * NEAR_FADE * 0.5, width * NEAR_FADE, viewZ.negate());
  return material;
}

/**
 * Build a sign. `width` and `height` are the plaque's size in metres for a title with one
 * line under it; more lines make the plaque taller instead of the letters smaller. The
 * sprite's anchor is the middle of the plaque.
 */
export function createSignPlaque(text: string, width: number, height: number, maxAnisotropy: number): THREE.Sprite {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const panelH = PAD_Y * 2 + TITLE_LINE + BODY_LINE * Math.max(0, lines.length - 1);
  const plaqueHeight = height * (panelH / TWO_LINE_HEIGHT);
  const panelW = Math.round((panelH * width) / plaqueHeight);

  const key = `${panelW}:${lines.join("\n")}`;
  let template = textures.get(key);
  if (!template) {
    template = paintPlaque(lines, panelW, panelH) ?? undefined;
    if (template) textures.set(key, template);
  }

  const material = createSignMaterial(width);
  if (template) {
    const texture = template.clone();
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;
    material.map = texture;
  }
  const sprite = new THREE.Sprite(material);
  const layoutH = MARGIN + panelH + MARGIN_BOTTOM;
  sprite.scale.set((width * (panelW + MARGIN * 2)) / panelW, (plaqueHeight * layoutH) / panelH, 1);
  sprite.center.set(0.5, (MARGIN_BOTTOM + panelH / 2) / layoutH);
  sprite.name = `Label_${text.slice(0, 18)}`;
  sprite.renderOrder = 20;
  return sprite;
}
