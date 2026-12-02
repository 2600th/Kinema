import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { getPaintMaterial, paintedMesh } from "./paint";
import {
  createAwningGeometry,
  createBandBall,
  createBeachBall,
  createBottleGeometry,
  createBrickGeometry,
  createBullseyeGeometry,
  createBuntingGeometry,
  createCanGeometry,
  createCoasterGeometry,
  createCounterGeometry,
  createCrate,
  createCrawlTunnel,
  createDomino,
  createDrum,
  createKerbGeometry,
  createLadder,
  createLampPost,
  createPlatform,
  createPlinthGeometry,
  createPostGeometry,
  createSpinner,
  createStripedPoleGeometry,
  createToyBlock,
  ladderRungHeights,
  type PlatformMark,
} from "./sandboxKit";
import { TOY_PALETTE } from "./toyStyle";

const boundsOf = (object: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(object);
const sizeOf = (object: THREE.Object3D): THREE.Vector3 => boundsOf(object).getSize(new THREE.Vector3());

/** The distinct colours painted on a mesh, as hex numbers. */
function coloursOf(mesh: THREE.Mesh): Set<number> {
  const colour = mesh.geometry.getAttribute("color");
  const seen = new Set<number>();
  const c = new THREE.Color();
  for (let i = 0; i < colour.count; i++) seen.add(c.fromBufferAttribute(colour, i).getHex());
  return seen;
}

describe("sandbox kit: platforms", () => {
  const size = new THREE.Vector3(5, 0.2, 5);

  it("fills its collider: the walkable top is the collider's top, give or take the tread", () => {
    const bounds = boundsOf(createPlatform(size, { color: TOY_PALETTE.sunny }, "p"));
    expect(bounds.max.y).toBeGreaterThanOrEqual(size.y / 2);
    expect(bounds.max.y).toBeLessThan(size.y / 2 + 0.02);
    expect(bounds.min.y).toBeCloseTo(-size.y / 2, 3);
    expect(bounds.max.x).toBeCloseTo(size.x / 2, 3);
    expect(bounds.max.z).toBeCloseTo(size.z / 2, 3);
  });

  it("is a white body with a coloured tread, so it stands out from a floor of its own colour", () => {
    const colours = coloursOf(createPlatform(size, { color: TOY_PALETTE.sky }, "p"));
    expect(colours.has(TOY_PALETTE.white)).toBe(true);
    expect(colours.has(TOY_PALETTE.sky)).toBe(true);
  });

  it.each<PlatformMark>(["forward", "sideways", "lift", "spin", "boost", "star"])(
    "paints a %s mark inside the tread, a hair above it",
    (mark) => {
      const plain = createPlatform(size, { color: TOY_PALETTE.sunny }, "plain");
      const marked = createPlatform(size, { color: TOY_PALETTE.sunny, mark }, "marked");
      expect(marked.geometry.getAttribute("position").count).toBeGreaterThan(
        plain.geometry.getAttribute("position").count,
      );
      const bounds = boundsOf(marked);
      expect(bounds.max.y).toBeLessThan(size.y / 2 + 0.03);
      expect(bounds.max.x).toBeLessThanOrEqual(size.x / 2 + 1e-6);
      expect(bounds.max.z).toBeLessThanOrEqual(size.z / 2 + 1e-6);
    },
  );

  it("hangs a hover pod below the deck, never above it", () => {
    const bounds = boundsOf(createPlatform(size, { color: TOY_PALETTE.sunny, pod: true }, "p"));
    expect(bounds.min.y).toBeLessThan(-size.y / 2 - 0.3);
    expect(bounds.max.y).toBeLessThan(size.y / 2 + 0.02);
  });

  it("keeps rails outside the walkable top", () => {
    const bounds = boundsOf(createPlatform(size, { color: TOY_PALETTE.sunny, rails: true }, "p"));
    expect(bounds.max.x).toBeGreaterThan(size.x / 2);
    expect(bounds.max.x).toBeLessThan(size.x / 2 + 0.2);
  });

  it("survives a sliver of a size: a lane painted on the floor", () => {
    const lane = createPlatform(new THREE.Vector3(3.4, 0.02, 3.1), { color: TOY_PALETTE.sky, mark: "forward" }, "p");
    expect(lane.geometry.getAttribute("position").count).toBeGreaterThan(0);
  });
});

describe("sandbox kit: loose toys fit their colliders", () => {
  it.each([
    ["crate", (s: THREE.Vector3) => createCrate(s, TOY_PALETTE.coral, "c"), new THREE.Vector3(1.3, 1.3, 1.3)],
    [
      "toy block",
      (s: THREE.Vector3) => createToyBlock(s, TOY_PALETTE.mint, TOY_PALETTE.coral, "b"),
      new THREE.Vector3(0.5, 0.5, 0.5),
    ],
    [
      "domino",
      (s: THREE.Vector3) => createDomino(s, [6, 4], TOY_PALETTE.coral, "d"),
      new THREE.Vector3(0.42, 2.15, 1.95),
    ],
  ])("%s", (_name, build, collider) => {
    const size = sizeOf(build(collider));
    for (const axis of ["x", "y", "z"] as const) {
      expect(size[axis]).toBeGreaterThan(collider[axis] * 0.97);
      expect(size[axis]).toBeLessThan(collider[axis] + 0.05);
    }
  });

  it("balls are spheres of the collider's radius, in more than one colour", () => {
    for (const ball of [createBeachBall(0.72, "a"), createBandBall(0.62, TOY_PALETTE.grape, "b")]) {
      ball.geometry.computeBoundingSphere();
      expect(ball.geometry.boundingSphere?.radius).toBeCloseTo(ball.name === "a" ? 0.72 : 0.62, 2);
      expect(coloursOf(ball).size).toBeGreaterThanOrEqual(3);
    }
  });

  it("a domino shows the pips it was asked for on both faces", () => {
    const blank = createDomino(new THREE.Vector3(0.4, 2, 1.5), [1, 1], TOY_PALETTE.sky, "a");
    const full = createDomino(new THREE.Vector3(0.4, 2, 1.5), [6, 6], TOY_PALETTE.sky, "b");
    expect(full.geometry.getAttribute("position").count).toBeGreaterThan(blank.geometry.getAttribute("position").count);
  });

  it("bottles, cans and bricks match the cylinders and boxes that stand in for them", () => {
    const bottle = new THREE.Mesh(createBottleGeometry(0.12, 0.44, TOY_PALETTE.sky));
    expect(sizeOf(bottle).y).toBeCloseTo(0.44, 3);
    expect(sizeOf(bottle).x).toBeCloseTo(0.24, 1);
    const can = new THREE.Mesh(createCanGeometry(0.1, 0.28, TOY_PALETTE.coral));
    expect(sizeOf(can).y).toBeCloseTo(0.28, 3);
    const brick = new THREE.Mesh(createBrickGeometry(new THREE.Vector3(0.4, 0.25, 0.22), TOY_PALETTE.coral));
    expect(sizeOf(brick).x).toBeCloseTo(0.4, 3);
    expect(sizeOf(brick).z).toBeCloseTo(0.22, 3);
  });
});

describe("sandbox kit: set pieces", () => {
  it("a spinner is as wide as its collider's disc and stands on a point", () => {
    const spinner = createSpinner(2.5, 0.5, "s");
    const bounds = boundsOf(spinner);
    expect(bounds.max.x).toBeCloseTo(2.5, 2);
    expect(bounds.min.y).toBeCloseTo(-0.25, 3);
  });

  it("a drum has the collider's radius along its length, with rims proud of it", () => {
    const size = sizeOf(createDrum(1.55, 9.5, "d"));
    expect(size.y).toBeGreaterThanOrEqual(9.5);
    expect(size.y).toBeLessThan(9.7);
    expect(size.x / 2).toBeGreaterThan(1.55);
    expect(size.x / 2).toBeLessThan(1.7);
  });

  it("a ladder stands on its origin with a rung within reach all the way up", () => {
    const height = 4.2;
    const bounds = boundsOf(createLadder(height, "l"));
    expect(bounds.min.y).toBeCloseTo(0, 3);
    expect(bounds.max.y).toBeGreaterThan(height);
    const rungs = ladderRungHeights(height);
    expect(rungs[0]).toBeLessThan(0.5);
    expect(rungs.at(-1)).toBeGreaterThan(height - 0.4);
    for (let i = 1; i < rungs.length; i++) expect(rungs[i] - rungs[i - 1]).toBeLessThan(0.5);
  });

  it("a crawl tunnel leaves the asked clearance under its roof and a lower bar at each mouth", () => {
    const tunnel = createCrawlTunnel(2.98, 1.22, 9.6, "t");
    const bounds = boundsOf(tunnel);
    expect(bounds.min.y).toBeCloseTo(0, 3);
    expect(bounds.max.y).toBeGreaterThan(1.3);
    expect(bounds.max.z).toBeGreaterThan(4.8 + 0.3);
    // Nothing but the two fences stands inside the tunnel's width.
    const position = tunnel.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) < 1.1) expect(Math.abs(position.getX(i))).toBeGreaterThan(1.2);
    }
  });

  it("a lamp post is a painted post carrying one glowing globe", () => {
    const lamp = createLampPost(TOY_PALETTE.teal);
    const [post, globe] = lamp.children as THREE.Mesh[];
    expect(post.material).toBe(getPaintMaterial());
    expect((globe.material as THREE.MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1);
    expect(globe.position.y).toBeGreaterThan(boundsOf(post).max.y);
  });

  it("a kerb is as long as its collider and alternates coral and white", () => {
    const along = new THREE.Vector3(16, 0.45, 0.5);
    const kerb = paintedMesh(createKerbGeometry(along, 1), "k");
    expect(sizeOf(kerb).x).toBeCloseTo(16, 1);
    expect(coloursOf(kerb)).toEqual(new Set([TOY_PALETTE.coral, TOY_PALETTE.white]));
    const across = paintedMesh(createKerbGeometry(new THREE.Vector3(0.5, 0.7, 40), 4), "k");
    expect(sizeOf(across).z).toBeCloseTo(40, 1);
    expect(sizeOf(across).x).toBeCloseTo(0.5, 2);
  });

  it("booth pieces merge into one painted model", () => {
    const booth = paintedMesh(
      [
        ...createAwningGeometry(19.6, 1.15, 0.3, TOY_PALETTE.coral),
        ...createBuntingGeometry(16.5, 0.55),
        ...createBullseyeGeometry(0.8),
        ...createCounterGeometry(new THREE.Vector3(4.2, 0.72, 1.85), TOY_PALETTE.coral),
        ...createCoasterGeometry(0.44, TOY_PALETTE.sky),
        ...createStripedPoleGeometry(1.3, 0.07, TOY_PALETTE.coral),
        ...createPlinthGeometry(1.05, 0.25, TOY_PALETTE.sunny),
        ...createPostGeometry(3, 0.14, TOY_PALETTE.mint),
      ],
      "booth",
    );
    expect(booth.material).toBe(getPaintMaterial());
    expect(booth.castShadow).toBe(true);
    expect(coloursOf(booth).size).toBeGreaterThan(5);
  });

  it("an awning slopes down and away from the wall it hangs on", () => {
    const awning = paintedMesh(createAwningGeometry(19.6, 1.15, 0.3, TOY_PALETTE.coral), "a");
    const bounds = boundsOf(awning);
    expect(bounds.max.z).toBeGreaterThan(1.1);
    expect(bounds.min.y).toBeLessThan(-0.3);
    expect(bounds.max.y).toBeLessThan(0.1);
  });
});
