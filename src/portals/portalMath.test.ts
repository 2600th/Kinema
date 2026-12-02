import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  crossedPortal,
  type PortalFrame,
  signedDistance,
  transferDirection,
  transferPoint,
  withinAperture,
  yawDelta,
} from "./portalMath";

function frame(x: number, y: number, z: number, yaw: number, pitch = 0): PortalFrame {
  return {
    position: new THREE.Vector3(x, y, z),
    quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, "YXZ")),
    halfWidth: 1,
    halfHeight: 1.4,
  };
}

const expectVec = (v: THREE.Vector3, x: number, y: number, z: number) => {
  expect(v.x).toBeCloseTo(x, 5);
  expect(v.y).toBeCloseTo(y, 5);
  expect(v.z).toBeCloseTo(z, 5);
};

describe("portal transfer", () => {
  // A faces +Z at the origin; B faces +X at (10, 0, 0).
  const a = frame(0, 0, 0, 0);
  const b = frame(10, 0, 0, Math.PI / 2);

  it("maps a point just behind A to just in front of B", () => {
    const out = transferPoint(new THREE.Vector3(0, 0.5, -0.1), a, b);
    expectVec(out, 10.1, 0.5, 0);
    expect(signedDistance(out, b)).toBeCloseTo(0.1, 5);
  });

  it("carries momentum: walking into A means walking out of B", () => {
    // Moving through A means travelling along -Z; out of B is along B's normal (+X).
    expectVec(transferDirection(new THREE.Vector3(0, 0, -5), a, b), 5, 0, 0);
    // Vertical velocity is untouched by upright portals.
    expectVec(transferDirection(new THREE.Vector3(0, -3, 0), a, b), 0, -3, 0);
  });

  it("keeps left and right consistent like a doorway", () => {
    // Entering A on its right side (+X seen from the front) exits on B's left (seen from B's front).
    const out = transferPoint(new THREE.Vector3(0.5, 0, -0.01), a, b);
    // B's right (seen from its front) is -Z; left is +Z.
    expect(out.z).toBeCloseTo(0.5, 5);
  });

  it("turns a fall into a floor portal into a fall out of a ceiling portal", () => {
    const floor = frame(0, 0, 0, 0, -Math.PI / 2); // normal +Y
    const ceiling = frame(0, 8, 0, 0, Math.PI / 2); // normal -Y
    expectVec(transferDirection(new THREE.Vector3(0, -12, 0), floor, ceiling), 0, -12, 0);
    const out = transferPoint(new THREE.Vector3(0, -0.2, 0), floor, ceiling);
    expect(out.y).toBeCloseTo(7.8, 5);
  });
});

describe("portal crossing", () => {
  const a = frame(0, 1.4, 0, 0);

  it("detects a pass from the front through the aperture", () => {
    expect(crossedPortal(new THREE.Vector3(0, 1.2, 0.2), new THREE.Vector3(0, 1.2, -0.05), a)).toBe(true);
  });

  it("ignores passes from behind, beside the ring, or that stay in front", () => {
    expect(crossedPortal(new THREE.Vector3(0, 1.2, -0.2), new THREE.Vector3(0, 1.2, 0.05), a)).toBe(false);
    expect(crossedPortal(new THREE.Vector3(1.6, 1.2, 0.2), new THREE.Vector3(1.6, 1.2, -0.05), a)).toBe(false);
    expect(crossedPortal(new THREE.Vector3(0, 1.2, 0.4), new THREE.Vector3(0, 1.2, 0.1), a)).toBe(false);
  });

  it("uses an elliptical aperture", () => {
    expect(withinAperture(new THREE.Vector3(0.9, 1.4, 0), a)).toBe(true);
    expect(withinAperture(new THREE.Vector3(0.9, 2.6, 0), a)).toBe(false);
  });
});

describe("yawDelta", () => {
  it("measures the heading change between two horizontal directions", () => {
    // Heading pi (facing -Z) to heading pi/2 (facing +X) is a quarter turn clockwise.
    expect(yawDelta(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0))).toBeCloseTo(-Math.PI / 2, 5);
    expect(yawDelta(new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0))).toBe(0);
  });
});
