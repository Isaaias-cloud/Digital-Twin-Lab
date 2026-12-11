import { CylinderGeometry, Mesh, MeshStandardMaterial, Object3D, SpotLight } from "three";
import { toThreePoint } from "./coordinates.js";

export class VirtualLight {
  constructor(manifest, parent) {
    this.parent = parent;
    const data = manifest.lighting.virtual_spot;
    // Component STL files are exported in the local frame of their manifest
    // parent. Do not subtract the turret's root translation a second time.
    const frameOffset = data.frame === "world" ? parent.position.clone() : undefined;
    const position = toThreePoint(data.position_scad);
    const targetPosition = toThreePoint(data.target_scad);
    if (frameOffset) {
      position.sub(frameOffset);
      targetPosition.sub(frameOffset);
    }

    // Keep the manifest anchor and orientation available without adding scene
    // illumination that spills over the excavator's original materials.
    this.light = new SpotLight(0xffd7a0, 0, 220, Math.PI / 5.5, 0.38, 1.2);
    this.light.name = "virtual-spotlight-anchor";
    this.light.visible = false;
    this.light.position.copy(position);

    this.target = new Object3D();
    this.target.position.copy(targetPosition);
    this.target.name = "virtual-spotlight-target";

    const radius = Number(data.base_radius_mm) || 1.6;
    const height = 0.25;
    this.lensMaterial = new MeshStandardMaterial({
      color: 0x111111,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.28,
      metalness: 0.08,
      toneMapped: false,
    });
    // The STL already contains the black cylindrical base. This thin cap is
    // placed exactly on its top surface and is the only emissive surface.
    this.lens = new Mesh(new CylinderGeometry(radius, radius, height, 20), this.lensMaterial);
    this.lens.name = "rear-engine-light-cap";
    this.lens.position.copy(position);
    this.lens.castShadow = false;
    this.lens.receiveShadow = false;

    parent.add(this.light, this.target, this.lens);
    this.light.target = this.target;
    this.on = false;
  }

  setOn(value) {
    this.on = Boolean(value);
    // Only the dedicated lamp lens changes. The imported excavator materials
    // are intentionally never traversed or mutated here.
    this.lensMaterial.emissive.setHex(this.on ? 0xffd27a : 0x000000);
    this.lensMaterial.emissiveIntensity = this.on ? 3.4 : 0;
    this.lensMaterial.needsUpdate = true;
  }

  toggle() {
    this.setOn(!this.on);
    return this.on;
  }

  dispose() {
    this.parent.remove(this.light, this.target, this.lens);
    this.light.shadow.map?.dispose();
    this.lens.geometry.dispose();
    this.lensMaterial.dispose();
  }
}
