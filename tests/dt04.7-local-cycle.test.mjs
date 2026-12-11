import test from "node:test";
import assert from "node:assert/strict";
import { VirtualCommandEngine } from "../src/commands.js";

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

test("el diagnóstico local mantiene el ciclo durante 60 s sin WSS ni renovación", () => {
  const engine = new VirtualCommandEngine({ initialPose, jointLimits, safetyTimeoutMs: 3000 });
  engine.startLocalCycle();
  const samples = advance(engine, 60);
  const state = engine.snapshot();

  assert.equal(state.diagnosticCycle, true);
  assert.equal(state.armMotion.localDiagnostic, true);
  assert.equal(state.armLeaseRemaining, Infinity);
  assert.equal(state.cycleDirection, 1);
  assert.ok(state.cycleCount >= 18);
  assert.ok(samples.some(({ cyclePhase }) => cyclePhase < 0.03));
  assert.ok(samples.some(({ cyclePhase }) => cyclePhase > 0.97));
  assert.ok(samples.every(({ jointPose }) => jointPose.J2 >= 0 && jointPose.J2 <= 85 && jointPose.J3 >= -145 && jointPose.J3 <= -15 && jointPose.J4 >= -100 && jointPose.J4 <= 70));
});

test("las fases locales tienen orden de recogida y no saltan en el cierre", () => {
  const engine = new VirtualCommandEngine({ initialPose, jointLimits });
  engine.startLocalCycle();
  const samples = advance(engine, 4);
  const byPhase = (minimum, maximum) => samples.filter(({ cyclePhase }) => cyclePhase >= minimum && cyclePhase < maximum);
  const phase0 = byPhase(0.02, 0.15);
  const phase1 = byPhase(0.2, 0.37);
  const phase2 = byPhase(0.42, 0.53);
  const phase3 = byPhase(0.58, 0.78);
  assert.ok(phase0.at(-1).jointPose.J2 > phase0[0].jointPose.J2);
  assert.ok(phase1.at(-1).jointPose.J3 > phase1[0].jointPose.J3);
  assert.ok(phase2.at(-1).jointPose.J4 > phase2[0].jointPose.J4);
  assert.ok(phase3.at(-1).jointPose.J2 < phase3[0].jointPose.J2);
  assert.ok(phase3.at(-1).jointPose.J3 < phase3[0].jointPose.J3);
  assert.ok(samples.every(({ jointPose }) => Number.isFinite(jointPose.J2) && Number.isFinite(jointPose.J3) && Number.isFinite(jointPose.J4)));
});

test("el botón local conserva la pose al detener y permite reanudar", () => {
  const engine = new VirtualCommandEngine({ initialPose, jointLimits });
  engine.startLocalCycle();
  advance(engine, 7);
  engine.stop("Ciclo continuo local detenido");
  const held = engine.snapshot().jointPose;
  assert.equal(engine.snapshot().diagnosticCycle, false);
  assert.equal(engine.snapshot().stopReason, "Ciclo continuo local detenido");
  advance(engine, 5);
  assert.deepEqual(engine.snapshot().jointPose, held);
  engine.startLocalCycle();
  advance(engine, 0.5);
  assert.notDeepEqual(engine.snapshot().jointPose, held);
});
