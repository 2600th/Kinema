import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { deepen, mergePainted, paint, paintByFace, paintedMesh } from "./paint";
import { createStarGeometry } from "./starGeometry";
import { TOY_PALETTE } from "./toyStyle";

/**
 * Set pieces for the sandbox stations, modelled as toys: white-bodied platforms with a coloured
 * tread, framed crates, alphabet blocks, dominoes, striped balls, a carnival booth. Each builder
 * returns painted geometry (see paint.ts) sized to the collider the station gives it, with the
 * origin at the collider's centre unless the builder says otherwise, so swapping a look never
 * changes how a station plays.
 */

const WHITE = TOY_PALETTE.white;
/** Thickness of the coloured tread on a platform, and how far it stands proud of the body. */
const TREAD = 0.03;
const TREAD_PROUD = 0.006;
/** Painted marks sit this far above the tread: clear of depth fighting at the far end of a bay. */
const MARK_LIFT = 0.012;

function roundedBox(width: number, height: number, depth: number, radius = 0.06): THREE.BufferGeometry {
  const limit = Math.min(width, height, depth) / 2 - 0.001;
  return new RoundedBoxGeometry(width, height, depth, 3, Math.max(0.002, Math.min(radius, limit)));
}

/** A flat chevron lying on the ground, pointing along -Z, centred on the origin. */
function chevron(width: number, length: number): THREE.BufferGeometry {
  const half = width / 2;
  const back = -length / 2;
  const band = length * 0.48;
  const shape = new THREE.Shape();
  shape.moveTo(-half, back);
  shape.lineTo(0, length / 2 - band);
  shape.lineTo(half, back);
  shape.lineTo(half, back + band);
  shape.lineTo(0, length / 2);
  shape.lineTo(-half, back + band);
  shape.closePath();
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

/** A flat five-pointed star lying on the ground, one point toward -Z. */
export function createFlatStarGeometry(radius: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.46;
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) shape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
    else shape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

/** A flat ring lying on the ground. */
function groundRing(inner: number, outer: number, arc = Math.PI * 2): THREE.BufferGeometry {
  return new THREE.RingGeometry(inner, outer, 40, 1, 0, arc).rotateX(-Math.PI / 2);
}

export type PlatformMark = "none" | "forward" | "sideways" | "lift" | "spin" | "boost" | "star";

export interface PlatformLook {
  /** Colour of the tread on top. */
  color: number;
  /** Colour of the body under the tread. */
  body?: number;
  /** What is painted on the tread, telling the player what the platform does. */
  mark?: PlatformMark;
  /** Hang a hover pod under the deck, for platforms that float clear of the floor. */
  pod?: boolean;
  /** Raised rails along the two long (Z) edges, just outside the walkable top. */
  rails?: boolean;
}

function platformMarks(mark: PlatformMark, width: number, depth: number, y: number): THREE.BufferGeometry[] {
  const reach = Math.min(width, depth);
  const marks: THREE.BufferGeometry[] = [];
  if (mark === "forward") {
    const count = THREE.MathUtils.clamp(Math.floor(depth / 1.5), 1, 5);
    const size = Math.min(width * 0.5, 1.5);
    for (let i = 0; i < count; i++) {
      const z = ((i + 0.5) / count - 0.5) * depth * 0.84;
      marks.push(chevron(size, size * 0.62).translate(0, y, z));
    }
  } else if (mark === "sideways") {
    const size = Math.min(depth * 0.5, 1.3);
    for (const side of [-1, 1]) {
      for (const step of [0.55, 1.3]) {
        marks.push(
          chevron(size, size * 0.62)
            .rotateY((side * -Math.PI) / 2)
            .translate(side * Math.min(width * 0.36, reach * 0.14 + step * size * 0.5), y, 0),
        );
      }
    }
  } else if (mark === "lift") {
    marks.push(groundRing(reach * 0.26, reach * 0.33).translate(0, y, 0));
    marks.push(chevron(reach * 0.26, reach * 0.17).translate(0, y, -reach * 0.03));
  } else if (mark === "spin") {
    for (const turn of [0, Math.PI]) {
      marks.push(
        groundRing(reach * 0.25, reach * 0.32, Math.PI * 0.72)
          .rotateY(turn)
          .translate(0, y, 0),
      );
      // Arrow head at the leading end of each arc.
      marks.push(
        chevron(reach * 0.2, reach * 0.14)
          .rotateY(Math.PI / 2)
          .translate(reach * 0.285, y, 0)
          .rotateY(turn + Math.PI * 0.72)
          .translate(0, 0, 0),
      );
    }
  } else if (mark === "boost") {
    marks.push(groundRing(reach * 0.3, reach * 0.37).translate(0, y, 0));
    marks.push(groundRing(reach * 0.15, reach * 0.22).translate(0, y, 0));
    marks.push(new THREE.CircleGeometry(reach * 0.07, 24).rotateX(-Math.PI / 2).translate(0, y, 0));
  } else if (mark === "star") {
    marks.push(createFlatStarGeometry(reach * 0.24).translate(0, y, 0));
  }
  return marks;
}

/**
 * A toy platform: a white rounded body with a coloured tread let into its top. `size` is the
 * collider; the hover pod and the rails are outside it.
 */
export function createPlatformGeometry(size: THREE.Vector3, look: PlatformLook): THREE.BufferGeometry[] {
  const { x: width, y: height, z: depth } = size;
  const inset = Math.min(0.14, Math.min(width, depth) * 0.09);
  const top = height / 2;
  const parts = [
    paint(roundedBox(width, height, depth, Math.min(0.07, height * 0.45)), look.body ?? WHITE),
    paint(
      roundedBox(width - inset * 2, TREAD, depth - inset * 2, 0.012).translate(0, top - TREAD / 2 + TREAD_PROUD, 0),
      look.color,
    ),
  ];
  for (const mark of platformMarks(look.mark ?? "none", width - inset * 2, depth - inset * 2, top + MARK_LIFT)) {
    parts.push(paint(mark, WHITE));
  }
  if (look.pod) {
    const radius = Math.min(width, depth) * 0.36;
    parts.push(
      paint(
        new THREE.CylinderGeometry(radius, radius * 0.45, 0.34, 24).translate(0, -top - 0.17, 0),
        deepen(look.color, 0.14),
      ),
      paint(new THREE.SphereGeometry(radius * 0.32, 16, 10).translate(0, -top - 0.36, 0), TOY_PALETTE.sunny),
    );
  }
  if (look.rails) {
    for (const side of [-1, 1]) {
      parts.push(
        paint(roundedBox(0.16, 0.2, depth, 0.07).translate(side * (width / 2 + 0.07), top + 0.02, 0), look.color),
      );
    }
  }
  return parts;
}

/** A toy platform as a mesh. */
export function createPlatform(size: THREE.Vector3, look: PlatformLook, name: string): THREE.Mesh {
  return paintedMesh(createPlatformGeometry(size, look), name);
}

/** A framed toy crate with a star on each side. `size` is the collider, centred on the origin. */
export function createCrateGeometry(size: THREE.Vector3, color: number): THREE.BufferGeometry[] {
  const { x: width, y: height, z: depth } = size;
  const least = Math.min(width, height, depth);
  const beam = least * 0.13;
  const proud = Math.min(0.02, least * 0.03);
  const frame = WHITE;
  const parts = [paint(roundedBox(width - proud * 2, height - proud * 2, depth - proud * 2, least * 0.05), color)];
  const hx = width / 2 - beam / 2;
  const hy = height / 2 - beam / 2;
  const hz = depth / 2 - beam / 2;
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      parts.push(
        paint(roundedBox(width, beam, beam, beam * 0.3).translate(0, a * hy, b * hz), frame),
        paint(roundedBox(beam, height, beam, beam * 0.3).translate(a * hx, 0, b * hz), frame),
        paint(roundedBox(beam, beam, depth, beam * 0.3).translate(a * hx, b * hy, 0), frame),
      );
    }
  }
  const star = least * 0.2;
  for (const turn of [0, 1, 2, 3]) {
    const reach = turn % 2 === 0 ? depth / 2 : width / 2;
    parts.push(
      paint(
        createStarGeometry(star, proud)
          .translate(0, 0, reach - proud)
          .rotateY((turn * Math.PI) / 2),
        TOY_PALETTE.sunny,
      ),
    );
  }
  return parts;
}

/** A framed toy crate as a mesh. */
export function createCrate(size: THREE.Vector3, color: number, name: string): THREE.Mesh {
  return paintedMesh(createCrateGeometry(size, color), name);
}

/**
 * An alphabet-style block: a coloured cube with a white plate and a coloured dot on every face.
 * `size` is the collider, centred on the origin.
 */
export function createToyBlockGeometry(size: THREE.Vector3, color: number, accent: number): THREE.BufferGeometry[] {
  const least = Math.min(size.x, size.y, size.z);
  const parts = [paint(roundedBox(size.x, size.y, size.z, least * 0.14), color)];
  const plate = 0.012;
  const faces: Array<[THREE.Euler, number, number, number]> = [
    [new THREE.Euler(0, 0, 0), size.x, size.y, size.z / 2],
    [new THREE.Euler(0, Math.PI, 0), size.x, size.y, size.z / 2],
    [new THREE.Euler(0, Math.PI / 2, 0), size.z, size.y, size.x / 2],
    [new THREE.Euler(0, -Math.PI / 2, 0), size.z, size.y, size.x / 2],
    [new THREE.Euler(-Math.PI / 2, 0, 0), size.x, size.z, size.y / 2],
    [new THREE.Euler(Math.PI / 2, 0, 0), size.x, size.z, size.y / 2],
  ];
  for (const [turn, faceWidth, faceHeight, reach] of faces) {
    const matrix = new THREE.Matrix4().makeRotationFromEuler(turn);
    parts.push(
      paint(
        roundedBox(faceWidth * 0.7, faceHeight * 0.7, plate, 0.005)
          .translate(0, 0, reach + plate / 2 - 0.004)
          .applyMatrix4(matrix),
        WHITE,
      ),
      paint(
        new THREE.CylinderGeometry(least * 0.19, least * 0.19, plate, 24)
          .rotateX(Math.PI / 2)
          .translate(0, 0, reach + plate - 0.002)
          .applyMatrix4(matrix),
        accent,
      ),
    );
  }
  return parts;
}

/** An alphabet-style block as a mesh. */
export function createToyBlock(size: THREE.Vector3, color: number, accent: number, name: string): THREE.Mesh {
  return paintedMesh(createToyBlockGeometry(size, color, accent), name);
}

const PIP_LAYOUTS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-0.5, 0.5],
    [0.5, -0.5],
  ],
  3: [
    [-0.5, 0.5],
    [0, 0],
    [0.5, -0.5],
  ],
  4: [
    [-0.5, 0.5],
    [0.5, 0.5],
    [-0.5, -0.5],
    [0.5, -0.5],
  ],
  5: [
    [-0.5, 0.5],
    [0.5, 0.5],
    [0, 0],
    [-0.5, -0.5],
    [0.5, -0.5],
  ],
  6: [
    [-0.5, 0.5],
    [0.5, 0.5],
    [-0.5, 0],
    [0.5, 0],
    [-0.5, -0.5],
    [0.5, -0.5],
  ],
};

/**
 * A domino standing on end: thin along X, tall along Y. `pips` are the counts (1 to 6) on its
 * upper and lower halves.
 */
export function createDomino(size: THREE.Vector3, pips: [number, number], pipColor: number, name: string): THREE.Mesh {
  const parts = [paint(roundedBox(size.x, size.y, size.z, Math.min(size.x * 0.42, 0.08)), WHITE)];
  const pipRadius = Math.min(size.z, size.y / 2) * 0.085;
  const proud = 0.01;
  for (const face of [-1, 1]) {
    const x = face * (size.x / 2 + proud / 2 - 0.003);
    parts.push(paint(roundedBox(proud, 0.035, size.z * 0.78, 0.004).translate(x, 0, 0), pipColor));
    pips.forEach((count, half) => {
      const centerY = (half === 0 ? 1 : -1) * size.y * 0.25;
      for (const [u, v] of PIP_LAYOUTS[THREE.MathUtils.clamp(Math.round(count), 1, 6)]) {
        parts.push(
          paint(
            new THREE.CylinderGeometry(pipRadius, pipRadius, proud, 16)
              .rotateZ(Math.PI / 2)
              .translate(x, centerY + v * size.y * 0.3, u * size.z * 0.55),
            pipColor,
          ),
        );
      }
    });
  }
  return paintedMesh(parts, name);
}

/** A beach ball: six gores and a white cap at each pole. */
export function createBeachBall(radius: number, name: string): THREE.Mesh {
  const gores = [TOY_PALETTE.coral, WHITE, TOY_PALETTE.sunny, WHITE, TOY_PALETTE.sky, WHITE];
  const geometry = paintByFace(new THREE.SphereGeometry(radius, 24, 18), (center) => {
    if (Math.abs(center.y) > radius * 0.93) return WHITE;
    const turn = (Math.atan2(center.z, center.x) + Math.PI) / (Math.PI * 2);
    return gores[Math.min(5, Math.floor(turn * 6))];
  });
  return paintedMesh([geometry], name);
}

/** A rubber ball in one colour with a white band round its middle and a dot at each pole. */
export function createBandBall(radius: number, color: number, name: string): THREE.Mesh {
  const geometry = paintByFace(new THREE.SphereGeometry(radius, 24, 18), (center) => {
    if (Math.abs(center.y) < radius * 0.2) return WHITE;
    return Math.abs(center.y) > radius * 0.86 ? TOY_PALETTE.sunny : color;
  });
  return paintedMesh([geometry], name);
}

/**
 * A spinning top's disc, widest at the top, with target rings painted on it. Matches a cone of
 * `radius` at the top face and `height` tall, centred on the origin.
 */
export function createSpinner(radius: number, height: number, name: string): THREE.Mesh {
  const top = height / 2;
  const profile = [
    new THREE.Vector2(0, -top),
    new THREE.Vector2(radius * 0.08, -top),
    new THREE.Vector2(radius * 0.97, top - height * 0.24),
    new THREE.Vector2(radius, top - height * 0.12),
    new THREE.Vector2(radius, top),
    new THREE.Vector2(0, top),
  ];
  const rings = [TOY_PALETTE.sunny, WHITE, TOY_PALETTE.coral, WHITE, TOY_PALETTE.sky, WHITE, TOY_PALETTE.coral];
  const disc = paintByFace(new THREE.LatheGeometry(profile, 48), (center) => {
    if (center.y < top - 0.001) return center.y > top - height * 0.2 ? TOY_PALETTE.coral : WHITE;
    return rings[Math.min(rings.length - 1, Math.floor((Math.hypot(center.x, center.z) / radius) * rings.length))];
  });
  // The lathe's flat top is a fan of long triangles; rings need it cut into bands.
  const bands: THREE.BufferGeometry[] = [];
  for (let i = 0; i < rings.length; i++) {
    bands.push(
      paint(
        groundRing((radius * i) / rings.length, (radius * (i + 1)) / rings.length).translate(0, top + 0.004, 0),
        rings[i],
      ),
    );
  }
  const knob = paint(new THREE.SphereGeometry(radius * 0.09, 16, 12).translate(0, top + radius * 0.05, 0), WHITE);
  return paintedMesh([disc, ...bands, knob], name);
}

/**
 * A rolling drum, axis along Y (the station lays it on its side): lengthwise stripes so its
 * spin is visible, with a rim at each end.
 */
export function createDrum(radius: number, length: number, name: string): THREE.Mesh {
  const stripes = 16;
  const side = paintByFace(new THREE.CylinderGeometry(radius, radius, length, stripes * 3, 1), (center) => {
    if (Math.abs(center.y) > length / 2 - 0.001) return WHITE;
    const turn = (Math.atan2(center.z, center.x) + Math.PI) / (Math.PI * 2);
    return Math.floor(turn * stripes) % 2 === 0 ? TOY_PALETTE.coral : WHITE;
  });
  const parts = [side];
  for (const end of [-1, 1]) {
    parts.push(
      paint(
        new THREE.TorusGeometry(radius, 0.08, 10, 40).rotateX(Math.PI / 2).translate(0, (end * length) / 2, 0),
        TOY_PALETTE.sunny,
      ),
      paint(
        new THREE.CylinderGeometry(radius * 0.3, radius * 0.3, 0.05, 20).translate(0, end * (length / 2 + 0.02), 0),
        TOY_PALETTE.sunny,
      ),
    );
  }
  return paintedMesh(parts, name);
}

/** Rung heights for a ladder of this height, bottom to top. */
export function ladderRungHeights(height: number): number[] {
  const count = Math.max(4, Math.floor(height / 0.45));
  return Array.from({ length: count }, (_, i) => 0.4 + (i * (height - 0.7)) / (count - 1));
}

/** A playground ladder: round rails with ball caps and round rungs. Origin at the foot, centred. */
export function createLadder(height: number, name: string): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * 0.6;
    parts.push(
      paint(new THREE.CylinderGeometry(0.075, 0.075, height, 14).translate(x, height / 2, 0), TOY_PALETTE.sky),
      paint(new THREE.SphereGeometry(0.12, 14, 10).translate(x, height, 0), TOY_PALETTE.sunny),
      paint(new THREE.CylinderGeometry(0.13, 0.16, 0.1, 14).translate(x, 0.05, 0), WHITE),
    );
  }
  for (const y of ladderRungHeights(height)) {
    parts.push(paint(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 12).rotateZ(Math.PI / 2).translate(0, y, 0), WHITE));
  }
  return paintedMesh(parts, name);
}

/** A candy-striped pole with a ball on top. Origin at the foot. */
export function createStripedPoleGeometry(height: number, radius: number, color: number): THREE.BufferGeometry[] {
  const bands = Math.max(3, Math.round(height / 0.45));
  const bandHeight = height / bands;
  const parts: THREE.BufferGeometry[] = [
    paint(new THREE.CylinderGeometry(radius * 1.7, radius * 2, 0.16, 18).translate(0, 0.08, 0), WHITE),
  ];
  for (let band = 0; band < bands; band++) {
    parts.push(
      paint(
        new THREE.CylinderGeometry(radius, radius, bandHeight, 14).translate(0, bandHeight * (band + 0.5), 0),
        band % 2 ? WHITE : color,
      ),
    );
  }
  parts.push(paint(new THREE.SphereGeometry(radius * 1.6, 16, 12).translate(0, height + radius, 0), TOY_PALETTE.sunny));
  return parts;
}

/**
 * A station lamp: a striped post carrying a glowing globe in the station's colour. Origin at the
 * foot. The globe is its own mesh: it is the only part that glows.
 */
export function createLampPost(color: number, height = 3.5): THREE.Group {
  const lamp = new THREE.Group();
  lamp.name = "StationLamp";
  const post = paintedMesh(
    [
      ...createStripedPoleGeometry(height, 0.1, color).slice(0, -1),
      paint(new THREE.CylinderGeometry(0.2, 0.13, 0.14, 16).translate(0, height + 0.07, 0), TOY_PALETTE.sunny),
    ],
    "StationLampPost",
  );
  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 18, 14),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2, roughness: 0.2 }),
  );
  globe.name = "StationLampHead";
  globe.position.y = height + 0.4;
  lamp.add(post, globe);
  return lamp;
}

/**
 * A crawl tunnel: a striped roof on two rows of posts, close enough together that only a
 * crouching hero fits through and the player can still see them inside. Origin on the floor at
 * the tunnel's centre; it runs along Z. `clearance` is the height of the roof's underside.
 */
export function createCrawlTunnel(width: number, clearance: number, length: number, name: string): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const posts = Math.max(2, Math.round(length / 0.6));
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 0.09);
    parts.push(paint(roundedBox(0.2, 0.16, length, 0.06).translate(x, 0.08, 0), TOY_PALETTE.coral));
    for (let i = 0; i <= posts; i++) {
      const z = (i / posts - 0.5) * (length - 0.3);
      parts.push(
        paint(
          new THREE.CylinderGeometry(0.07, 0.07, clearance, 10).translate(x, clearance / 2, z),
          i % 2 ? TOY_PALETTE.sky : WHITE,
        ),
      );
    }
  }
  const slats = Math.max(2, Math.round(length / 0.8));
  const slat = length / slats;
  for (let i = 0; i < slats; i++) {
    parts.push(
      paint(
        roundedBox(width + 0.24, 0.14, slat - 0.02, 0.05).translate(0, clearance + 0.07, (i + 0.5) * slat - length / 2),
        i % 2 ? WHITE : TOY_PALETTE.coral,
      ),
    );
  }
  for (const end of [-1, 1]) {
    parts.push(
      paint(
        roundedBox(width + 0.36, 0.26, 0.36, 0.09).translate(0, clearance + 0.05, end * (length / 2 + 0.24)),
        TOY_PALETTE.sunny,
      ),
    );
  }
  return paintedMesh(parts, name);
}

/** A milk bottle for knocking over: white, with a coloured label and cap. Centred on the origin. */
export function createBottleGeometry(radius: number, height: number, label: number): THREE.BufferGeometry {
  const profile = [
    [0, 0],
    [0.92, 0],
    [1, 0.06],
    [1, 0.5],
    [0.62, 0.72],
    [0.42, 0.78],
    [0.42, 0.9],
    [0.52, 0.92],
    [0.52, 1],
    [0, 1],
  ].map(([r, y]) => new THREE.Vector2(r * radius, (y - 0.5) * height));
  return paintByFace(new THREE.LatheGeometry(profile, 14), (center) => {
    const y = center.y / height + 0.5;
    if (y > 0.89) return TOY_PALETTE.coral;
    return y > 0.16 && y < 0.44 ? label : WHITE;
  });
}

/** A tin can: bright rims, a coloured label with a white stripe. Centred on the origin. */
export function createCanGeometry(radius: number, height: number, label: number): THREE.BufferGeometry {
  return paintByFace(new THREE.CylinderGeometry(radius, radius, height, 14, 6), (center) => {
    const y = Math.abs(center.y) / (height / 2);
    if (y > 0.67) return 0xdfe6ee;
    return y < 0.2 ? WHITE : label;
  });
}

/** A target board for a throwing lane: rings round a gold centre, facing +Z, on a white disc. */
export function createBullseyeGeometry(radius: number): THREE.BufferGeometry[] {
  const rings = [WHITE, TOY_PALETTE.coral, WHITE, TOY_PALETTE.coral, TOY_PALETTE.sunny];
  return rings.map((color, i) => {
    const ring = radius * (1 - i / rings.length);
    return paint(
      new THREE.CylinderGeometry(ring, ring, 0.04 + i * 0.012, 36)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.02 + i * 0.006),
      color,
    );
  });
}

/**
 * A market-stall awning: striped cloth sloping down toward +Z with a scalloped edge. Origin at
 * the middle of its high back edge.
 */
export function createAwningGeometry(
  width: number,
  depth: number,
  drop: number,
  color: number,
): THREE.BufferGeometry[] {
  const stripes = Math.max(4, Math.round(width / 0.9));
  const stripe = width / stripes;
  const slope = Math.atan2(drop, depth);
  const run = Math.hypot(depth, drop);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < stripes; i++) {
    const x = (i + 0.5) * stripe - width / 2;
    const tone = i % 2 ? WHITE : color;
    parts.push(
      paint(
        new THREE.BoxGeometry(stripe, 0.07, run)
          .translate(0, 0, run / 2)
          .rotateX(slope)
          .translate(x, 0, 0),
        tone,
      ),
      // The scallop: half a disc hanging from the front edge.
      paint(
        new THREE.CylinderGeometry(stripe / 2, stripe / 2, 0.07, 16, 1, false, Math.PI / 2, Math.PI)
          .rotateX(-Math.PI / 2)
          .translate(x, -drop - 0.02, depth),
        tone,
      ),
    );
  }
  return parts;
}

/** A line of pennants sagging between two points `width` apart. Origin midway, at the ends' height. */
export function createBuntingGeometry(width: number, sag: number): THREE.BufferGeometry[] {
  const colors = [TOY_PALETTE.coral, TOY_PALETTE.sunny, TOY_PALETTE.sky, TOY_PALETTE.mint, TOY_PALETTE.bubblegum];
  const flags = Math.max(5, Math.round(width / 0.7));
  const flagWidth = (width / flags) * 0.78;
  const shape = new THREE.Shape();
  shape.moveTo(-flagWidth / 2, 0);
  shape.lineTo(flagWidth / 2, 0);
  shape.lineTo(0, -flagWidth * 1.15);
  shape.closePath();
  const parts: THREE.BufferGeometry[] = [];
  const dip = (x: number) => -sag * (1 - ((2 * x) / width) ** 2);
  for (let i = 0; i < flags; i++) {
    const x = ((i + 0.5) / flags - 0.5) * width;
    parts.push(
      paint(
        new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false }).translate(x, dip(x), -0.0125),
        colors[i % colors.length],
      ),
    );
  }
  const line = new THREE.CatmullRomCurve3(
    Array.from({ length: 9 }, (_, i) => {
      const x = (i / 8 - 0.5) * width;
      return new THREE.Vector3(x, dip(x) + 0.01, 0);
    }),
  );
  parts.push(paint(new THREE.TubeGeometry(line, 24, 0.018, 6), WHITE));
  return parts;
}

/**
 * A shop counter: a coloured cabinet under a white top that overhangs a little. `size` is the
 * collider, centred on the origin.
 */
export function createCounterGeometry(size: THREE.Vector3, color: number): THREE.BufferGeometry[] {
  const top = 0.1;
  return [
    paint(roundedBox(size.x - 0.12, size.y - top, size.z - 0.12, 0.07).translate(0, -top / 2, 0), color),
    paint(
      roundedBox(size.x - 0.06, 0.14, size.z - 0.06, 0.05).translate(0, -size.y / 2 + 0.07, 0),
      deepen(color, 0.16),
    ),
    paint(roundedBox(size.x, top, size.z, 0.045).translate(0, size.y / 2 - top / 2, 0), WHITE),
  ];
}

/** A round mat that marks where a throwable sits. Origin at its underside. */
export function createCoasterGeometry(radius: number, color: number): THREE.BufferGeometry[] {
  return [
    paint(new THREE.CylinderGeometry(radius, radius * 1.04, 0.03, 28).translate(0, 0.015, 0), WHITE),
    paint(new THREE.CylinderGeometry(radius * 0.78, radius * 0.78, 0.012, 28).translate(0, 0.036, 0), color),
  ];
}

/** A row of fairground bulbs, lit. Origin at the middle of the row; it runs along X. */
export function createBulbRow(width: number, count: number): THREE.Mesh {
  const bulbs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.075, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xfff1c2, emissive: 0xffc93c, emissiveIntensity: 1.8, roughness: 0.3 }),
    count,
  );
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    bulbs.setMatrixAt(i, matrix.makeTranslation(((i + 0.5) / count - 0.5) * width, 0, 0));
  }
  bulbs.name = "BulbRow";
  return bulbs;
}

/**
 * A kerb of alternating coral and white blocks. `size` is the collider, centred on the origin;
 * the blocks run along its longer horizontal side.
 */
export function createKerbGeometry(size: THREE.Vector3, block = 2): THREE.BufferGeometry[] {
  const alongZ = size.z > size.x;
  const length = alongZ ? size.z : size.x;
  const depth = alongZ ? size.x : size.z;
  const count = Math.max(1, Math.round(length / block));
  const step = length / count;
  const radius = Math.min(0.12, depth * 0.3, size.y * 0.3);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const offset = -length / 2 + step * (i + 0.5);
    const piece = roundedBox(step - 0.03, size.y, depth, radius);
    if (alongZ) piece.rotateY(Math.PI / 2);
    parts.push(paint(piece.translate(alongZ ? 0 : offset, 0, alongZ ? offset : 0), i % 2 ? WHITE : TOY_PALETTE.coral));
  }
  return parts;
}

/** A display plinth: a white drum with a coloured cap. Origin at its foot. */
export function createPlinthGeometry(radius: number, height: number, color: number): THREE.BufferGeometry[] {
  const cap = Math.min(0.06, height * 0.3);
  return [
    paint(
      new THREE.CylinderGeometry(radius, radius * 1.08, height - cap, 28).translate(0, (height - cap) / 2, 0),
      WHITE,
    ),
    paint(new THREE.CylinderGeometry(radius * 1.04, radius * 1.04, cap, 28).translate(0, height - cap / 2, 0), color),
  ];
}

/** A plain round post with a ball on top, for holding something up. Origin at the foot. */
export function createPostGeometry(height: number, radius: number, color: number): THREE.BufferGeometry[] {
  return [
    paint(new THREE.CylinderGeometry(radius * 1.5, radius * 1.8, 0.12, 16).translate(0, 0.06, 0), color),
    paint(new THREE.CylinderGeometry(radius, radius, height, 14).translate(0, height / 2, 0), WHITE),
  ];
}

/** A toy brick for a knock-down wall: a rounded block with two studs on top. Centred on the origin. */
export function createBrickGeometry(size: THREE.Vector3, color: number): THREE.BufferGeometry {
  const stud = Math.min(size.x * 0.16, size.z * 0.34);
  const parts = [paint(roundedBox(size.x, size.y, size.z, Math.min(size.y, size.z) * 0.16), color)];
  for (const side of [-1, 1]) {
    parts.push(
      paint(
        new THREE.CylinderGeometry(stud, stud, 0.02, 12).translate(side * size.x * 0.25, size.y / 2, 0),
        deepen(color, 0.08),
      ),
    );
  }
  return mergePainted(parts);
}
