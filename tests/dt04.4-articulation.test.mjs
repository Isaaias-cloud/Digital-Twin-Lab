import test from "node:test";
import assert from "node:assert/strict";
import { Group, Vector3 } from "three";
import { VirtualCommandEngine } from "../src/commands.js";
import { HydraulicSystem } from "../src/hydraulics.js";
import { toThreePoint } from "../src/coordinates.js";

const jointLimits = {
  J1: { limits_deg: [-180, 180] },
  J2: { limits_deg: [0, 85] },
  J3: { limits_deg: [-145, -15] },
  J4: { limits_deg: [-100, 70] },
};
const initialPose = { J1: 0, J2: 55, J3: -110, J4: -35 };

function advance(engine, seconds) {
  const samples = [];
  for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 0.1) samples.push(engine.update(0.1));
  return samples;
}

test("codes 9 and 10 rotate J1 in the physical left/right sense", () => {
  const left = new VirtualCommandEngine({ initialPose, jointLimits, safetyTimeoutMs: 5000 });
  left.dispatch(9);
  advance(left, 1);
  assert.ok(left.snapshot().jointPose.J1 > 0);
  assert.deepEqual(left.snapshot().motion, { left: 0, right: 0 });
  assert.equal(left.snapshot().movementActive, false);

  const right = new VirtualCommandEngine({ initialPose, jointLimits, safetyTimeoutMs: 5000 });
  right.dispatch(10);
  advance(right, 1);
  assert.ok(right.snapshot().jointPose.J1 < 0);
  assert.deepEqual(right.snapshot().motion, { left: 0, right: 0 });
  assert.equal(right.snapshot().movementActive, false);

  advance(left, 20);
  advance(right, 20);
  for (const engine of [left, right]) {
    assert.ok(engine.snapshot().jointPose.J1 <= 180);
    assert.ok(engine.snapshot().jointPose.J1 >= -180);
    assert.deepEqual(engine.snapshot().motion, { left: 0, right: 0 });
  }
});

function countDirectionReversals(engine, seconds) {
  let previous = engine.snapshot().cycleDirection;
  let reversals = 0;
  for (const snapshot of advance(engine, seconds)) {
    if (snapshot.cycleDirection !== previous) reversals += 1;
    previous = snapshot.cycleDirection;
  }
  return reversals;
}

test("code 12 completes closed coordinated J2-J4 cycles", () => {
  const engine = new VirtualCommandEngine({ initialPose, jointLimits, safetyTimeoutMs: 60000 });
  engine.dispatch(12, { durationMs: 60000 });
  assert.equal(engine.snapshot().cycleDirection, 1);
  const samples = advance(engine, 20);
  assert.ok(samples.some(({ jointPose }) => jointPose.J2 > initialPose.J2));
  assert.ok(samples.some(({ jointPose }) => jointPose.J3 > initialPose.J3));
  assert.ok(samples.some(({ jointPose }) => jointPose.J4 > initialPose.J4));
  assert.ok(samples.every(({ cycleDirection }) => cycleDirection === 1));
  assert.ok(engine.snapshot().cycleCount >= 6);
  assert.ok(samples.some(({ cyclePhase }) => cyclePhase < 0.03));
  assert.ok(samples.every(({ jointPose }) => jointPose.J2 >= 0 && jointPose.J2 <= 85));
  assert.ok(samples.every(({ jointPose }) => jointPose.J3 >= -145 && jointPose.J3 <= -15));
  assert.ok(samples.every(({ jointPose }) => jointPose.J4 >= -100 && jointPose.J4 <= 70));
});

test("code 13 traverses the same closed cycle in reverse", () => {
  const engine = new VirtualCommandEngine({ initialPose, jointLimits, safetyTimeoutMs: 60000 });
  engine.setJointPose({ J2: 80, J3: -35, J4: 25 });
  engine.dispatch(13, { durationMs: 60000 });
  assert.equal(engine.snapshot().cycleDirection, -1);
  const samples = advance(engine, 20);
  assert.ok(samples.every(({ cycleDirection }) => cycleDirection === -1));
  assert.ok(engine.snapshot().cycleCount >= 6);
  assert.equal(engine.snapshot().armMotion.type, "cycle");
});

test("cycle renewals preserve phase and direction, while stop and resume preserve pose", () => {
  const engine = new VirtualCommandEngine({ initialPose, jointLimits, safetyTimeoutMs: 60000 });
  engine.dispatch(12, { durationMs: 500 });
  advance(engine, 3.3);
  const beforeRenewal = engine.snapshot();
  engine.dispatch(12, { durationMs: 500 });
  const renewed = engine.snapshot();
  assert.ok(Math.abs(renewed.cyclePhase - beforeRenewal.cyclePhase) < 0.005);
  assert.equal(renewed.cycleDirection, beforeRenewal.cycleDirection);
  assert.equal(renewed.armMotion.commandCode, 12);

  advance(engine, 0.5);
  engine.dispatch(0);
  const held = engine.snapshot().jointPose;
  advance(engine, 2);
  assert.deepEqual(engine.snapshot().jointPose, held);

  engine.dispatch(12, { durationMs: 1000 });
  advance(engine, 0.5);
  assert.notDeepEqual(engine.snapshot().jointPose, held);
  for (const [id, { limits_deg: [minimum, maximum] }] of Object.entries(jointLimits)) {
    assert.ok(engine.snapshot().jointPose[id] >= minimum);
    assert.ok(engine.snapshot().jointPose[id] <= maximum);
  }
});

test("hydraulics convert world endpoints into their parent local frame", () => {
  const root = new Group();
  root.position.set(14, 3, -8);
  root.rotation.y = 0.7;
  const turret = new Group();
  const boom = new Group();
  const secondaryArm = new Group();
  const bucket = new Group();
  root.add(turret);
  turret.add(boom);
  boom.add(secondaryArm);
  secondaryArm.add(bucket);
  turret.position.set(2, 4, 1);
  boom.position.set(5, 2, 0);
  secondaryArm.position.set(4, 0, 0);
  bucket.position.set(3, 0, 0);

  const hydraulics = new HydraulicSystem().build();
  root.add(hydraulics.group);
  const refs = { turret, boom, secondaryArm, bucket };
  const endpointFactories = [
    ({ turret: t, boom: b }) => ({ base: t.localToWorld(toThreePoint([12, 5, 5])), tip: b.localToWorld(toThreePoint([23, 0, -5])) }),
    ({ boom: b, secondaryArm: a }) => ({ base: b.localToWorld(toThreePoint([24, 0, 6])), tip: a.localToWorld(toThreePoint([-7, 0, 4])) }),
    ({ secondaryArm: a, bucket: c }) => ({ base: a.localToWorld(toThreePoint([19, 0, 4])), tip: c.localToWorld(toThreePoint([3, 0, 5])) }),
  ];
  hydraulics.update(endpointFactories, refs);
  hydraulics.group.updateWorldMatrix(true, true);
  const expected = endpointFactories[0](refs);
  const actualBase = hydraulics.pistons[0].basePinMesh.getWorldPosition(new Vector3());
  const actualTip = hydraulics.pistons[0].tipPinMesh.getWorldPosition(new Vector3());
  assert.ok(actualBase.distanceTo(expected.base) < 1e-6);
  assert.ok(actualTip.distanceTo(expected.tip) < 1e-6);
});
