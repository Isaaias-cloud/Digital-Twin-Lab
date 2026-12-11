import { Group, Mesh, Quaternion } from "three";
import { componentMap } from "./manifest.js";
import { jointAxisInThree, toThreePoint } from "./coordinates.js";
import { createMaterial } from "./materials.js";

const DEG = Math.PI / 180;

export class ExcavatorModel {
  constructor(manifest, geometries) {
    this.manifest = manifest;
    this.geometries = geometries;
    this.components = componentMap(manifest);
    this.root = new Group();
    this.root.name = "excavator-root";
    this.joints = new Map();
    this.refs = {};
    this.meshes = [];
    this.materials = new Map();
    this.pose = Object.fromEntries(Object.entries(manifest.joints).map(([id, item]) => [id, item.initial_deg]));
  }

  build() {
    this.buildBaseAndTracks();
    this.buildKinematicHierarchy();
    this.buildHydraulicReferences();
    this.applyPose(this.pose);
    return this;
  }

  materialFor(id) {
    if (!this.materials.has(id)) this.materials.set(id, createMaterial(id, this.manifest));
    return this.materials.get(id);
  }

  meshFor(id) {
    const geometry = this.geometries.get(id);
    if (!geometry) throw new Error(`Falta la geometría STL: ${id}`);
    const mesh = new Mesh(geometry, this.materialFor(id));
    mesh.name = id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.meshes.push(mesh);
    return mesh;
  }

  buildBaseAndTracks() {
    const chassis = new Group();
    chassis.name = "chassis-lower";
    chassis.add(this.meshFor("chassis_lower"));
    this.root.add(chassis);
    this.refs.chassis = chassis;

    const trackPositions = this.manifest.tracks;
    this.refs.tracks = [];
    for (const [side, trackData] of Object.entries(trackPositions).filter(([key]) => ["left", "right"].includes(key))) {
      const track = new Group();
      track.name = `track-${side}`;
      track.position.copy(toThreePoint(trackData.position_scad));
      track.add(this.meshFor("track_frame"), this.meshFor("track_wheels"), this.meshFor("track_links"));
      track.userData.side = side;
      track.userData.driveDistance = 0;
      this.root.add(track);
      this.refs.tracks.push(track);
      this.refs[`${side}Track`] = track;
    }
  }

  buildKinematicHierarchy() {
    const hierarchy = new Map(this.manifest.assembly.hierarchy.map((item) => [item.id, item]));
    const turretDefinition = hierarchy.get("turret");
    const turret = new Group();
    turret.name = "turret-j1";
    turret.position.copy(toThreePoint(turretDefinition.position_scad));
    for (const id of ["turret_body", "cabin", "windows", "exterior_details"]) turret.add(this.meshFor(id));
    this.root.add(turret);
    this.refs.turret = turret;

    const boomDefinition = hierarchy.get("boom");
    const boom = new Group();
    boom.name = "boom-j2";
    boom.position.copy(toThreePoint(boomDefinition.position_scad));
    boom.add(this.meshFor("boom"), this.meshFor("boom_pins"));
    turret.add(boom);
    this.refs.boom = boom;

    const secondaryDefinition = hierarchy.get("secondary_arm");
    const secondaryArm = new Group();
    secondaryArm.name = "secondary-arm-j3";
    secondaryArm.position.copy(toThreePoint(secondaryDefinition.position_scad));
    secondaryArm.add(this.meshFor("secondary_arm"), this.meshFor("secondary_arm_pins"));
    boom.add(secondaryArm);
    this.refs.secondaryArm = secondaryArm;

    const bucketDefinition = hierarchy.get("bucket");
    const bucket = new Group();
    bucket.name = "bucket-j4";
    bucket.position.copy(toThreePoint(bucketDefinition.position_scad));
    bucket.add(this.meshFor("bucket"), this.meshFor("bucket_pins"));
    secondaryArm.add(bucket);
    this.refs.bucket = bucket;

    for (const jointId of ["J1", "J2", "J3", "J4"]) {
      const definition = this.manifest.joints[jointId];
      const target = { J1: turret, J2: boom, J3: secondaryArm, J4: bucket }[jointId];
      this.joints.set(jointId, { definition, target, axis: jointAxisInThree(definition, this.manifest) });
    }
  }

  buildHydraulicReferences() {
    this.hydraulicReferences = new Group();
    this.hydraulicReferences.name = "hydraulic-stl-references";
    for (const id of ["hydraulic_bodies", "hydraulic_rods", "hydraulic_pins"]) {
      const mesh = this.meshFor(id);
      mesh.visible = false;
      this.hydraulicReferences.add(mesh);
    }
    this.root.add(this.hydraulicReferences);
  }

  applyPose(pose) {
    for (const [id, value] of Object.entries(pose)) this.setJoint(id, value, false);
    return this.pose;
  }

  setJoint(id, value, emit = true) {
    const joint = this.joints.get(id);
    if (!joint) return;
    const [minimum, maximum] = joint.definition.limits_deg;
    const clamped = Math.min(maximum, Math.max(minimum, Number(value)));
    joint.target.quaternion.setFromAxisAngle(joint.axis, clamped * DEG);
    this.pose[id] = clamped;
    if (emit) this.onPoseChange?.({ ...this.pose });
  }

  resetPose() {
    this.applyPose(Object.fromEntries(Object.entries(this.manifest.joints).map(([id, item]) => [id, item.initial_deg])));
    this.onPoseChange?.({ ...this.pose });
  }

  setTrackDrive(side, distance) {
    const track = this.refs[`${side}Track`];
    if (track) track.userData.driveDistance = Number(distance) || 0;
  }

  dispose() {
    for (const material of this.materials.values()) material.dispose();
    for (const mesh of this.meshes) mesh.removeFromParent();
    this.root.clear();
  }
}

export function createHydraulicEndpointFactories() {
  return [
    ({ turret, boom }) => ({
      base: turret.localToWorld(toThreePoint([12, 5, 5])),
      tip: boom.localToWorld(toThreePoint([23, 0, -5])),
    }),
    ({ boom, secondaryArm }) => ({
      base: boom.localToWorld(toThreePoint([24, 0, 6])),
      tip: secondaryArm.localToWorld(toThreePoint([-7, 0, 4])),
    }),
    ({ secondaryArm, bucket }) => ({
      base: secondaryArm.localToWorld(toThreePoint([19, 0, 4])),
      tip: bucket.localToWorld(toThreePoint([3, 0, 5])),
    }),
  ];
}
