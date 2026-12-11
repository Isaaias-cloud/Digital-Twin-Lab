import { Box3, PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export function createCamera(container) {
  const camera = new PerspectiveCamera(42, 1, 0.1, 2000);
  const controls = new OrbitControls(camera, container);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = true;
  controls.minDistance = 65;
  controls.maxDistance = 600;
  controls.target.set(0, 38, 0);
  return { camera, controls };
}

export function frameObject(camera, controls, object) {
  const bounds = new Box3().setFromObject(object);
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  // Leave enough vertical and horizontal margin for the narrow split layout
  // and for responsive mobile viewports.
  const radius = Math.max(size.length() * 0.92, 175);
  controls.target.copy(center);
  camera.position.copy(center).add(new Vector3(-radius * 0.88, radius * 0.64, radius * 0.92));
  camera.near = Math.max(radius / 500, 0.1);
  camera.far = radius * 12;
  camera.updateProjectionMatrix();
  controls.update();
}
