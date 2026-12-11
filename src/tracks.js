import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial, Object3D, Vector3 } from "three";

const UP = new Vector3(0, 1, 0);
const TRACK_WIDTH = 16.5;
const TREAD_COUNT = 40;
const TREAD_LENGTH = 3.5;
const TRACK_HALF_LENGTH = 27;
const TRACK_RADIUS = 12;

export class TrackAnimator {
  constructor(trackGroups) {
    this.trackGroups = trackGroups;
    this.treadGeometry = new BoxGeometry(TREAD_LENGTH, 1.8, TRACK_WIDTH);
    this.treadMaterial = new MeshStandardMaterial({ color: 0x171a1a, roughness: 0.9, metalness: 0.08 });
    this.wheelGeometry = new CylinderGeometry(4, 4, 3.8, 20);
    this.wheelMaterial = new MeshStandardMaterial({ color: 0x2c302f, roughness: 0.65, metalness: 0.42 });
    this.hubGeometry = new CylinderGeometry(2.3, 2.3, 4.3, 20);
    this.hubMaterial = new MeshStandardMaterial({ color: 0x8e9693, roughness: 0.3, metalness: 0.72 });
    this.sharedObject = new Object3D();
    this.tracks = trackGroups.map((group) => this.createTrack(group));
  }

  createTrack(group) {
    const staticWheels = group.getObjectByName("track_wheels");
    const staticLinks = group.getObjectByName("track_links");
    if (staticWheels) staticWheels.visible = false;
    if (staticLinks) staticLinks.visible = false;

    const treadMesh = new InstancedMesh(this.treadGeometry, this.treadMaterial, TREAD_COUNT);
    treadMesh.name = "animated-track-links";
    treadMesh.castShadow = true;
    treadMesh.receiveShadow = true;
    group.add(treadMesh);

    const wheelGroup = new Group();
    wheelGroup.name = "animated-track-wheels";
    for (const x of [-TRACK_HALF_LENGTH, 0, TRACK_HALF_LENGTH]) {
      const wheel = new Group();
      wheel.position.set(x, 0, 0);
      wheel.name = `wheel-${x}`;
      const disk = new Mesh(Math.abs(x) === TRACK_HALF_LENGTH ? new CylinderGeometry(9, 9, 3.8, 24) : this.wheelGeometry, this.wheelMaterial);
      const hub = new Mesh(this.hubGeometry, this.hubMaterial);
      disk.rotation.x = Math.PI / 2;
      hub.rotation.x = Math.PI / 2;
      disk.castShadow = hub.castShadow = true;
      wheel.add(disk, hub);
      wheelGroup.add(wheel);
    }
    group.add(wheelGroup);
    return { group, treadMesh, wheelGroup, phase: 0, spin: 0, direction: 0 };
  }

  pathAt(distance) {
    const perimeter = 4 * TRACK_HALF_LENGTH + 2 * Math.PI * TRACK_RADIUS;
    let d = ((distance % perimeter) + perimeter) % perimeter;
    const straight = TRACK_HALF_LENGTH * 2;
    if (d < straight) return { position: new Vector3(-TRACK_HALF_LENGTH + d, TRACK_RADIUS, 0), angle: 0 };
    d -= straight;
    if (d < Math.PI * TRACK_RADIUS) {
      const theta = Math.PI / 2 - d / TRACK_RADIUS;
      return { position: new Vector3(TRACK_HALF_LENGTH + Math.cos(theta) * TRACK_RADIUS, Math.sin(theta) * TRACK_RADIUS, 0), angle: theta - Math.PI / 2 };
    }
    d -= Math.PI * TRACK_RADIUS;
    if (d < straight) return { position: new Vector3(TRACK_HALF_LENGTH - d, -TRACK_RADIUS, 0), angle: Math.PI };
    d -= straight;
    const theta = -Math.PI / 2 - d / TRACK_RADIUS;
    return { position: new Vector3(-TRACK_HALF_LENGTH + Math.cos(theta) * TRACK_RADIUS, Math.sin(theta) * TRACK_RADIUS, 0), angle: theta + Math.PI / 2 };
  }

  update(leftDistance, rightDistance, deltaSeconds) {
    const distances = [leftDistance, rightDistance];
    this.tracks.forEach((track, trackIndex) => {
      const distance = distances[trackIndex] ?? 0;
      track.phase += distance;
      track.spin += distance / TRACK_RADIUS;
      track.direction = Math.sign(distance);
      for (let index = 0; index < TREAD_COUNT; index += 1) {
        const sample = this.pathAt(track.phase + index * (4 * TRACK_HALF_LENGTH + 2 * Math.PI * TRACK_RADIUS) / TREAD_COUNT);
        this.sharedObject.position.copy(sample.position);
        this.sharedObject.rotation.set(0, 0, sample.angle);
        this.sharedObject.updateMatrix();
        track.treadMesh.setMatrixAt(index, this.sharedObject.matrix);
      }
      track.treadMesh.instanceMatrix.needsUpdate = true;
      for (const wheel of track.wheelGroup.children) wheel.rotation.z += distance / TRACK_RADIUS;
    });
  }

  reset() {
    this.tracks.forEach((track) => { track.phase = 0; track.spin = 0; });
    this.update(0, 0, 0);
  }

  dispose() {
    this.treadGeometry.dispose();
    this.treadMaterial.dispose();
    this.wheelGeometry.dispose();
    this.wheelMaterial.dispose();
    this.hubGeometry.dispose();
    this.hubMaterial.dispose();
  }
}
