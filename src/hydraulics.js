import { CylinderGeometry, Group, Mesh, SphereGeometry, Vector3 } from "three";
import { createHydraulicMaterial } from "./materials.js";
import { toThreePoint } from "./coordinates.js";

const UP = new Vector3(0, 1, 0);

function orientCylinder(mesh, start, end) {
  const direction = new Vector3().subVectors(end, start);
  const length = Math.max(direction.length(), 0.001);
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.scale.set(1, length / mesh.geometry.parameters.height, 1);
  mesh.quaternion.setFromUnitVectors(UP, direction.normalize());
}

export class HydraulicSystem {
  constructor() {
    this.group = new Group();
    this.group.name = "hydraulics-runtime";
    this.bodyMaterial = createHydraulicMaterial("body");
    this.rodMaterial = createHydraulicMaterial("rod");
    this.pinMaterial = createHydraulicMaterial("rod");
    this.pistons = [];
  }

  build() {
    // Each piston is intentionally rebuilt from endpoints, because DT01's
    // hydraulic STL files are a combined initial-pose snapshot.
    for (let index = 0; index < 3; index += 1) {
      const piston = new Group();
      piston.name = `hydraulic-piston-${index + 1}`;
      piston.body = new Mesh(new CylinderGeometry(2.3, 2.3, 1, 16), this.bodyMaterial);
      piston.rod = new Mesh(new CylinderGeometry(1.2, 1.2, 1, 16), this.rodMaterial);
      piston.body.material = this.bodyMaterial;
      piston.rod.material = this.rodMaterial;
      piston.basePin = new SphereGeometry(2.4, 16, 8);
      piston.tipPin = new SphereGeometry(2.0, 16, 8);
      piston.basePinMesh = new Mesh(piston.basePin, this.pinMaterial);
      piston.tipPinMesh = new Mesh(piston.tipPin, this.pinMaterial);
      piston.add(piston.body, piston.rod, piston.basePinMesh, piston.tipPinMesh);
      this.group.add(piston);
      this.pistons.push(piston);
    }
    return this;
  }

  update(endpointFactories, objectRefs) {
    objectRefs.turret.updateWorldMatrix(true, true);
    objectRefs.boom.updateWorldMatrix(true, true);
    objectRefs.secondaryArm.updateWorldMatrix(true, true);
    objectRefs.bucket.updateWorldMatrix(true, true);
    // The hydraulic group is parented to the excavator root. Endpoint
    // factories intentionally return world-space anchors, so convert them
    // exactly once to the hydraulic group's local frame before positioning
    // the piston meshes. This keeps the whole hydraulic assembly attached
    // when the chassis translates or rotates.
    this.group.updateWorldMatrix(true, true);
    endpointFactories.forEach((factory, index) => {
      const { base, tip } = factory(objectRefs);
      const baseLocal = this.group.worldToLocal(base.clone());
      const tipLocal = this.group.worldToLocal(tip.clone());
      const piston = this.pistons[index];
      const middle = new Vector3().lerpVectors(baseLocal, tipLocal, 0.58);
      orientCylinder(piston.body, baseLocal, middle);
      orientCylinder(piston.rod, middle, tipLocal);
      piston.basePinMesh.position.copy(baseLocal);
      piston.tipPinMesh.position.copy(tipLocal);
    });
  }

  dispose() {
    this.bodyMaterial.dispose();
    this.rodMaterial.dispose();
    this.pinMaterial.dispose();
    this.group.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
    });
  }
}

export function endpointFrom(parent, scadPoint) {
  return parent.localToWorld(toThreePoint(scadPoint));
}
