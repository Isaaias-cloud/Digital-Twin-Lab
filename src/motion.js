import { Vector3 } from "three";

const UP = new Vector3(0, 1, 0);

export class MotionSystem {
  constructor({ root, tracks, light, maxSpeed = 48, wheelBase = 42 }) {
    this.root = root;
    this.tracks = tracks;
    this.light = light;
    this.maxSpeed = maxSpeed;
    this.wheelBase = wheelBase;
  }

  update(snapshot, deltaSeconds) {
    const delta = Math.min(Math.max(Number(deltaSeconds) || 0, 0), 0.1);
    const leftSpeed = snapshot.motion.left * snapshot.speed * this.maxSpeed;
    const rightSpeed = snapshot.motion.right * snapshot.speed * this.maxSpeed;
    const linearSpeed = (leftSpeed + rightSpeed) * 0.5;
    const distance = linearSpeed * delta;
    const yaw = (rightSpeed - leftSpeed) * delta / this.wheelBase;
    if (distance !== 0) {
      const heading = new Vector3(1, 0, 0).applyAxisAngle(UP, this.root.rotation.y);
      this.root.position.addScaledVector(heading, distance);
    }
    this.root.rotation.y += yaw;
    this.root.position.y = 0;
    this.tracks.update(leftSpeed * delta, rightSpeed * delta, delta);
    this.light.setOn(snapshot.lightOn);
  }

  reset() {
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.tracks.reset();
    this.light.setOn(false);
  }
}
