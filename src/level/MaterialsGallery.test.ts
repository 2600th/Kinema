import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createMaterialsGallery, EXHIBIT_HEIGHT, EXHIBIT_RADIUS, MATERIAL_EXHIBITS } from "./MaterialsGallery";

const COLUMNS = [-16.8, -8.4, 0, 8.4, 16.8];

describe("materials gallery", () => {
  it("shows ten finishes, five to a row, each on its own plinth", () => {
    const gallery = createMaterialsGallery(COLUMNS, [3, -2], -4.9);
    expect(gallery.exhibits.map((exhibit) => exhibit.name)).toEqual(MATERIAL_EXHIBITS.map((exhibit) => exhibit.name));
    expect(new Set(gallery.exhibits.map((exhibit) => exhibit.name)).size).toBe(10);
    expect(gallery.exhibits.slice(0, 5).map((exhibit) => exhibit.position.z)).toEqual([3, 3, 3, 3, 3]);
    expect(gallery.exhibits.slice(5).map((exhibit) => exhibit.position.x)).toEqual(COLUMNS);
  });

  it("keeps every toy inside the space its collider claims, clear of the plinth", () => {
    const gallery = createMaterialsGallery(COLUMNS, [3, -2], -4.9);
    const box = new THREE.Box3();
    const sphere = new THREE.Sphere();
    for (const exhibit of gallery.exhibits) {
      const toy = gallery.objects.find((object) => object.name === `MatSample_${exhibit.name}`);
      expect(toy, exhibit.name).toBeDefined();
      box.setFromObject(toy as THREE.Object3D, true).getBoundingSphere(sphere);
      // The collider is a cylinder that wide and tall; a corner may poke a little past it.
      expect(sphere.center.distanceTo(exhibit.position), exhibit.name).toBeLessThan(0.3);
      expect(box.min.y, exhibit.name).toBeGreaterThan(EXHIBIT_HEIGHT - EXHIBIT_RADIUS - 0.2);
      expect(box.max.y, exhibit.name).toBeLessThan(EXHIBIT_HEIGHT + EXHIBIT_RADIUS + 0.2);
    }
  });

  it("turns the toys and pulses only the ones that glow", () => {
    const gallery = createMaterialsGallery(COLUMNS, [3, -2], -4.9);
    const first = gallery.objects[0];
    const before = first.rotation.y;
    gallery.update(0.5);
    expect(first.rotation.y).toBeGreaterThan(before);
    expect(Math.abs(first.position.y - EXHIBIT_HEIGHT)).toBeLessThan(0.06);
    // Neon's ring and star, and the magma core.
    expect(gallery.glowing).toHaveLength(3);
  });
});
