import { AmbientLight, Color, DirectionalLight, GridHelper, HemisphereLight, Mesh, MeshStandardMaterial, PlaneGeometry, Scene } from "three";

export function createScene() {
  const scene = new Scene();
  scene.background = new Color(0x0b1014);

  scene.add(new HemisphereLight(0xdce7ee, 0x12171b, 1.7));
  scene.add(new AmbientLight(0x8095a1, 0.35));
  const key = new DirectionalLight(0xfff0d1, 3.4);
  key.position.set(130, 180, 110);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -180;
  key.shadow.camera.right = 180;
  key.shadow.camera.top = 180;
  key.shadow.camera.bottom = -180;
  key.shadow.bias = -0.0004;
  scene.add(key);

  const ground = new Mesh(new PlaneGeometry(500, 500), new MeshStandardMaterial({ color: 0x11181c, roughness: 0.88, metalness: 0.05 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new GridHelper(420, 42, 0x3d4b50, 0x202a2f);
  grid.position.y = -0.94;
  grid.material.transparent = true;
  grid.material.opacity = 0.38;
  scene.add(grid);
  return scene;
}
