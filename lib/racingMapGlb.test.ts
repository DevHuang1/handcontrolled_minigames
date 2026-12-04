import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  mergeMapMeshes,
  sampleRoadHeightProfile,
} from "./racingMapGlb";
import { RACE_TRACKS, trackCenter, trackTangent } from "./racing";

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

describe("sampleRoadHeightProfile", () => {
  it("ignores overhead bridge ceilings and captures lateral road elevation", () => {
    const trackId = "nfs-cornerstone";
    const track = RACE_TRACKS[trackId];
    const startAngle = track.startAngle ?? 0;
    const center = trackCenter(startAngle, trackId);
    const tangent = trackTangent(startAngle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;

    const root = new THREE.Group();
    // Upward-facing road deck at y = -10
    const roadMat = new THREE.MeshStandardMaterial({
      name: "asphalt_nodynshadows",
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(center.x, -10, center.z);
    root.add(road);

    // Raised lateral shoulder (+0.8m) on the +normal edge only
    const shoulder = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), roadMat);
    shoulder.rotation.x = -Math.PI / 2;
    shoulder.position.set(
      center.x + nx * track.halfWidth,
      -9.2,
      center.z + nz * track.halfWidth,
    );
    root.add(shoulder);

    // Overhead bridge/building ceiling above the road at y = -4 (should be ignored)
    const overpassMat = new THREE.MeshStandardMaterial({
      name: "props_overpasses2_nodynshadows",
      side: THREE.DoubleSide,
    });
    const overpass = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      overpassMat,
    );
    overpass.rotation.x = -Math.PI / 2;
    overpass.position.set(center.x, -4, center.z);
    root.add(overpass);

    const profile = sampleRoadHeightProfile(root, trackId);
    expect(profile).not.toBeNull();
    expect(profile!.heights[0]).toBeCloseTo(-10, 2);
    // Lateral slice on the +normal edge should capture the raised shoulder (-9.2),
    // not stay flat at the centerline (-10).
    const rightEdgeHeight = profile!.grid[profile!.lateralSamples - 1];
    expect(rightEdgeHeight).toBeCloseTo(-9.2, 2);
  });
});
