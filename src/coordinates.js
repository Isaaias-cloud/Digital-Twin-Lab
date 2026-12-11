import { Matrix4, Vector3 } from "three";

// OpenSCAD [x, y, z] -> Three.js [x, z, -y].
export const OPENSCAD_TO_THREE = new Matrix4().set(
  1, 0, 0, 0,
  0, 0, 1, 0,
  0, -1, 0, 0,
  0, 0, 0, 1,
);

export function toThreePoint(point) {
  return new Vector3(point[0], point[2], -point[1]);
}

export function convertGeometry(geometry) {
  geometry.applyMatrix4(OPENSCAD_TO_THREE);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function jointAxisInThree(jointDefinition, manifest) {
  const axis = toThreePoint(jointDefinition.axis_scad);
  const conversion = manifest.coordinate_system.rotation_conversion;
  // J2-J4 are authored as OpenSCAD rotate([0,-J,0]); the signed equivalent
  // in Three.js is +Z, so the converted OpenSCAD axis is inverted once.
  if (conversion.openscad_Ry_negative_to_three_Rz && jointDefinition.axis_scad[1] !== 0) {
    axis.multiplyScalar(-1);
  }
  return axis.normalize();
}
