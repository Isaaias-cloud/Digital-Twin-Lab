import test from "node:test";
import assert from "node:assert/strict";
import { VirtualCommandEngine } from "../src/commands.js";

test("DT03 maps the four drive commands to independent track signs", () => {
  const engine = new VirtualCommandEngine({ safetyTimeoutMs: 5000 });

  assert.deepEqual(engine.dispatch(1).motion, { left: 1, right: 1 });
  assert.deepEqual(engine.dispatch(3).motion, { left: -1, right: -1 });
  assert.deepEqual(engine.dispatch(2).motion, { left: -1, right: 1 });
  assert.deepEqual(engine.dispatch(4).motion, { left: 1, right: -1 });
});

test("DETENER cancels both tracks immediately", () => {
  const engine = new VirtualCommandEngine();
  engine.dispatch(1);
  const stopped = engine.dispatch(0);
  assert.deepEqual(stopped.motion, { left: 0, right: 0 });
  assert.equal(stopped.movementActive, false);
});

test("delta time is clamped and safety timeout stops motion", () => {
  const engine = new VirtualCommandEngine({ safetyTimeoutMs: 50 });
  engine.dispatch(1);
  const state = engine.update(1);
  assert.equal(state.deltaSeconds, 0.1);
  assert.equal(state.movementActive, false);
  assert.deepEqual(state.motion, { left: 0, right: 0 });
});

test("speed, light and logical noise remain bounded and persistent", () => {
  const engine = new VirtualCommandEngine();
  assert.equal(engine.setSpeed(3).speed, 1);
  assert.equal(engine.setSpeed(-1).speed, 0);
  assert.equal(engine.dispatch(8).lightOn, true);
  assert.equal(engine.dispatch(5).noiseActive, true);
  assert.equal(engine.update(1).noiseActive, true);
  assert.equal(engine.dispatch(0).noiseActive, true);
  assert.equal(engine.dispatch(5).noiseActive, false);
  assert.equal(engine.dispatch(0).lightOn, true);
});

test("DEMO remains reserved while physical arm commands are mapped", () => {
  const engine = new VirtualCommandEngine();
  assert.match(engine.dispatch(7).lastEvent, /reservado/);
  assert.equal(engine.dispatch(9).armMotion.type, "j1");
  assert.deepEqual(engine.snapshot().unmapped, []);
  assert.equal(engine.dispatch(12).armMotion.type, "cycle");
});
