import test from "node:test";
import assert from "node:assert/strict";
import { VirtualCommandEngine } from "../src/commands.js";
import { createAuthorizedCatalog } from "../src/remote/catalog.js";
import { RemoteTwinSession } from "../src/remote/sync.js";

const vehicleId = 4;
const jointLimits = {
  J2: { limits_deg: [0, 85] },
  J3: { limits_deg: [-145, -15] },
  J4: { limits_deg: [-100, 70] },
};
const initialPose = { J2: 55, J3: -110, J4: -35 };

function advance(engine, seconds, onFrame = () => {}) {
  const frames = Math.round(seconds / 0.1);
  for (let frame = 0; frame < frames; frame += 1) {
    onFrame(frame);
    engine.update(0.1);
  }
}

class SimulatedWss {
  static instances = [];
  constructor() {
    this.readyState = 0;
    this.listeners = new Map();
    SimulatedWss.instances.push(this);
  }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  emit(type, value = {}) { this.listeners.get(type)?.(value); }
  close(code = 1000, reason = "local") { this.readyState = 3; this.emit("close", { code, reason }); }
}

function catalog() {
  return createAuthorizedCatalog([
    { id_comando: 40, id_vehiculo: vehicleId, codigo: 0, nombre: "DETENER", activo: true },
    { id_comando: 52, id_vehiculo: vehicleId, codigo: 12, nombre: "MIRAR_ARRIBA", activo: true },
    { id_comando: 53, id_vehiculo: vehicleId, codigo: 13, nombre: "MIRAR_ABAJO", activo: true },
  ], vehicleId);
}

function createFlow() {
  const engine = new VirtualCommandEngine({ initialPose, jointLimits, safetyTimeoutMs: 3000 });
  const diagnostics = [];
  const remote = new RemoteTwinSession({
    WebSocketImpl: SimulatedWss,
    onCommand: (command, payload) => {
      const state = engine.dispatch(command.codigo, payload);
      diagnostics.push({
        code: command.codigo,
        phase: state.cyclePhase,
        direction: state.cycleDirection,
        pose: state.jointPose,
        leaseRemainingMs: state.armLeaseRemaining,
        renewal: Boolean(payload.renewal),
      });
      return state;
    },
    onStop: (reason) => engine.dispatch(0, { reason }),
  });
  remote.attachSession({
    accessToken: "synthetic-token",
    vehicles: [{ id_vehiculo: vehicleId, nombre: "Simulada" }],
    selectedVehicleId: vehicleId,
    catalog: catalog(),
  });
  const socket = SimulatedWss.instances.at(-1);
  socket.readyState = 1;
  socket.emit("open");
  const publish = (event) => socket.emit("message", { data: JSON.stringify({ id_vehiculo: vehicleId, ...event }) });
  return { engine, remote, socket, publish, diagnostics };
}

function movementEvent(code, origin = "MANUAL", id = null) {
  return {
    event: "nuevo_movimiento",
    id_comando: code === 12 ? 52 : code === 13 ? 53 : 40,
    codigo: code,
    origen: origin,
    entregado: false,
    ...(id === null ? {} : { id_movimiento: id }),
  };
}

test("el flujo WSS simulado del joystick mantiene 12 durante 30 s y cruza varios extremos", () => {
  SimulatedWss.instances = [];
  const flow = createFlow();
  flow.publish(movementEvent(12, "MANUAL", 100));
  const phases = [];
  advance(flow.engine, 30, (frame) => {
    // El frontend principal renueva manualmente cada 500 ms y sus ecos
    // nuevo_movimiento no traen id_movimiento ni duracion_ms.
    if ((frame + 1) % 5 === 0) flow.publish(movementEvent(12, "RENOVACION_MANUAL"));
    const state = flow.engine.snapshot();
    phases.push({ phase: state.cyclePhase, direction: state.cycleDirection, pose: state.jointPose });
  });
  const state = flow.engine.snapshot();
  assert.equal(state.armMotion.commandCode, 12);
  assert.ok(state.cycleRenewals >= 50);
  assert.ok(phases.every((sample) => sample.direction === 1));
  assert.ok(phases.some((sample) => sample.phase < 0.03));
  assert.ok(phases.every(({ pose }) => pose.J2 >= 0 && pose.J2 <= 85 && pose.J3 >= -145 && pose.J3 <= -15 && pose.J4 >= -100 && pose.J4 <= 70));
  assert.equal(state.stopReason, null);
  assert.equal(flow.remote.state.virtual.status, "SIMULATING");
});

test("el flujo WSS simulado mantiene 13, no reinicia fase en renovaciones y detiene al liberar", () => {
  SimulatedWss.instances = [];
  const flow = createFlow();
  flow.engine.setJointPose({ J2: 80, J3: -35, J4: 25 });
  flow.publish(movementEvent(13, "MANUAL", 200));
  advance(flow.engine, 8, (frame) => {
    if ((frame + 1) % 5 === 0) flow.publish(movementEvent(13, "RENOVACION_MANUAL"));
  });
  const beforeStop = flow.engine.snapshot();
  assert.equal(beforeStop.armMotion.commandCode, 13);
  assert.ok(beforeStop.cycleRenewals >= 10);
  const renewalPhases = flow.diagnostics.filter((item) => item.renewal).map((item) => item.phase);
  assert.ok(renewalPhases.every((phase, index) => index === 0 || Math.min(Math.abs(phase - renewalPhases[index - 1]), 1 - Math.abs(phase - renewalPhases[index - 1])) < 0.3));

  flow.publish(movementEvent(0, "MANUAL", 201));
  const stoppedPose = flow.engine.snapshot().jointPose;
  assert.equal(flow.engine.snapshot().armMotion, null);
  assert.equal(flow.engine.snapshot().stopReason, "DETENER: movimiento cancelado");
  advance(flow.engine, 3);
  assert.deepEqual(flow.engine.snapshot().jointPose, stoppedPose);
});

test("sin renovaciones la concesión física expira, pero WSS detiene la animación virtual", () => {
  SimulatedWss.instances = [];
  const flow = createFlow();
  flow.publish(movementEvent(12, "MANUAL", 300));
  advance(flow.engine, 3.1);
  assert.equal(flow.engine.snapshot().armMotion.commandCode, 12);
  assert.equal(flow.engine.snapshot().virtualCycleActive, true);
  assert.equal(flow.engine.snapshot().armLeaseRemaining, 0);
  assert.equal(flow.remote.state.virtual.status, "SIMULATING");
  flow.socket.emit("close", { code: 1006, reason: "network" });
  assert.equal(flow.remote.state.virtual.status, "STOPPED");
  assert.equal(flow.engine.snapshot().stopReason, "WSS closed");
});
