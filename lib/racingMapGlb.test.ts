import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { mergeMapMeshes } from "./racingMapGlb";

function boxMesh(material: THREE.Material, x: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  mesh.position.x = x;
  return mesh;
}

describe("mergeMapMeshes", () => {
  it("collapses static map props into one mesh per material", () => {
    const root = new THREE.Group();
    const shared = new THREE.MeshBasicMaterial();
    const other = new THREE.MeshStandardMaterial();
    root.add(boxMesh(shared, 0), boxMesh(shared, 2), boxMesh(other, 4));

    const merged = mergeMapMeshes(root);
    expect(merged.children).toHaveLength(2);

    const bounds = merged.children.map((child) => {
      const box = new THREE.Box3().setFromObject(child);
      return [box.min.x, box.max.x];
    });
    expect(bounds).toEqual([
      [-0.5, 2.5],
      [3.5, 4.5],
    ]);
  });

  it("keeps multi-material meshes with baked transforms", () => {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial(),
    ]);
    mesh.position.set(1, 2, 3);
    root.add(mesh);

    const merged = mergeMapMeshes(root);
    expect(merged.children).toHaveLength(1);
    const box = new THREE.Box3().setFromObject(merged.children[0]);
    expect(box.min.toArray()).toEqual([0.5, 1.5, 2.5]);
    expect(box.max.toArray()).toEqual([1.5, 2.5, 3.5]);
  });
});
