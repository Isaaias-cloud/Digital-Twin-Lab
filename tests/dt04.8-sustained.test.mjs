import test from "node:test";
import assert from "node:assert/strict";
import { VirtualCommandEngine } from "../src/commands.js";
import { createAuthorizedCatalog } from "../src/remote/catalog.js";
import { RemoteTwinSession } from "../src/remote/sync.js";

const vehicleId = 4;
const initialPose = { J1: 0, J2: 55, J3: -110, J4: -35 };
const jointLimits = {
  J1: { limits_deg: [-180, 180] },
  J2: { limits_deg: [0, 85] },
  J3: { limits_deg: [-145, -15] },
  J4: { limits_deg: [-100, 70] },
};

class SimulatedWss {
  static instances = [];
  constructor() { this.readyState = 0; this.listeners = new Map(); SimulatedWss.instances.push(this); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  emit(type, value = {}) { this.listeners.get(type)?.(value); }
  close(code = 1000, reason = "local") { this.readyState = 3; this.emit("close", { code, reason }); }
}

function catalog() {
  return createAuthorizedCatalog([
    { id_comando: 40, id_vehiculo: vehicleId, codigo: 0, nombre: "DETENER", activo: true },
    { id_comando: 49, id_vehiculo: vehicleId, codigo: 9, nombre: "GIRAR_PALA_IZQUIERDA", activo: true },
    { id_comando: 50, id_vehiculo: vehicleId, codigo: 10, nombre: "GIRAR_PALA_DERECHA", activo: true },
    { id_comando: 52, id_vehiculo: vehicleId, codigo: 12, nombre: "MIRAR_ARRIBA", activo: true },
    { id_comando: 53, id_vehiculo: vehicleId, codigo: 13, nombre: "MIRAR_ABAJO", activo: true },
  ], vehicleId);
}

function createFlow() {
  SimulatedWss.instances = [];
  const engine = new VirtualCommandEngine({ initialPose, jointLimits, safetyTimeoutMs: 3000 });
  const remote = new RemoteTwinSession({
    WebSocketImpl: SimulatedWss,
    onCommand: (command, payload) => engine.dispatch(command.codigo, payload),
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
  const publish = (code, origin = "MANUAL", extra = {}) => socket.emit("message", {
    data: JSON.stringify({
      event: "nuevo_movimiento",
      id_vehiculo: vehicleId,
      id_comando: code === 0 ? 40 : code === 9 ? 49 : code === 10 ? 50 : code === 12 ? 52 : 53,
      codigo: code,
      origen: origin,
      entregado: false,
      ...extra,
    }),
  });
  return { engine, remote, socket, publish };
}

function advance(flow, seconds, { renewCode = null } = {}) {
  const frames = Math.round(seconds / 0.1);
  for (let frame = 0; frame < frames; frame += 1) {
    if (renewCode !== null && (frame + 1) % 5 === 0) flow.publish(renewCode, "RENOVACION_MANUAL");
    flow.engine.update(0.1);
  }
}

test("DT04.8 mantiene MIRAR_ARRIBA mientras llegan renovaciones WSS sin reiniciar fase", () => {
  const flow = createFlow();
  flow.publish(12, "MANUAL", { id_movimiento: 1200 });
  const phases = [];
  advance(flow, 30, { renewCode: 12 });
  for (let frame = 0; frame < 10; frame += 1) {
    flow.engine.update(0.1);
    phases.push(flow.engine.snapshot().cyclePhase);
  }
  const state = flow.engine.snapshot();
  assert.equal(state.armMotion.commandCode, 12);
  assert.equal(state.cycleDirection, 1);
  assert.ok(state.cycleRenewals >= 60);
  assert.ok(state.cycleCount >= 9);
  assert.ok(phases.some((phase) => phase > 0.01));
  assert.equal(state.stopReason, null);
});

test("DT04.8 mantiene MIRAR_ABAJO en sentido inverso durante renovaciones", () => {
  const flow = createFlow();
  flow.publish(13, "MANUAL", { id_movimiento: 1300 });
  advance(flow, 30, { renewCode: 13 });
  const state = flow.engine.snapshot();
  assert.equal(state.armMotion.commandCode, 13);
  assert.equal(state.cycleDirection, -1);
  assert.ok(state.cycleRenewals >= 60);
  assert.ok(state.cycleCount >= 9);
  assert.equal(state.stopReason, null);
});

test("DT04.9 una sola activación remota mantiene ambos ciclos hasta DETENER", () => {
  const up = createFlow();
  up.publish(12, "MANUAL", { id_movimiento: 1400 });
  advance(up, 30);
  const upState = up.engine.snapshot();
  assert.equal(upState.armMotion.commandCode, 12);
  assert.equal(upState.virtualCycleActive, true);
  assert.ok(upState.cycleCount >= 9);
  assert.equal(upState.armLeaseRemaining, 0);
  up.publish(0, "MANUAL", { id_movimiento: 1401 });
  assert.equal(up.engine.snapshot().armMotion, null);

  const down = createFlow();
  down.publish(13, "MANUAL", { id_movimiento: 1402 });
  advance(down, 30);
  const downState = down.engine.snapshot();
  assert.equal(downState.armMotion.commandCode, 13);
  assert.equal(downState.virtualCycleActive, true);
  assert.equal(downState.cycleDirection, -1);
  assert.ok(downState.cycleCount >= 9);
  down.publish(0, "MANUAL", { id_movimiento: 1403 });
  assert.equal(down.engine.snapshot().armMotion, null);
});

test("DT04.8 DETENER y pérdida de WSS paran inmediatamente y conservan la pose", () => {
  const flow = createFlow();
  flow.publish(12, "MANUAL", { id_movimiento: 1201 });
  advance(flow, 8, { renewCode: 12 });
  flow.publish(0, "MANUAL", { id_movimiento: 1202 });
  const stoppedPose = flow.engine.snapshot().jointPose;
  assert.equal(flow.engine.snapshot().armMotion, null);
  assert.equal(flow.engine.snapshot().stopReason, "DETENER: movimiento cancelado");
  advance(flow, 2);
  assert.deepEqual(flow.engine.snapshot().jointPose, stoppedPose);

  flow.publish(13, "MANUAL", { id_movimiento: 1301 });
  advance(flow, 2, { renewCode: 13 });
  flow.socket.close(1006, "network");
  assert.equal(flow.engine.snapshot().armMotion, null);
  assert.equal(flow.engine.snapshot().stopReason, "WSS closed");
});

test("DT04.9 logout y cambio de vehículo detienen sin reactivar la pose", async () => {
  const logoutFlow = createFlow();
  logoutFlow.publish(12, "MANUAL", { id_movimiento: 1500 });
  advance(logoutFlow, 4);
  await logoutFlow.remote.logout();
  assert.equal(logoutFlow.engine.snapshot().armMotion, null);
  assert.equal(logoutFlow.remote.state.virtual.status, "STOPPED");
  const logoutPose = logoutFlow.engine.snapshot().jointPose;
  advance(logoutFlow, 4);
  assert.deepEqual(logoutFlow.engine.snapshot().jointPose, logoutPose);

  const vehicleFlow = createFlow();
  vehicleFlow.publish(13, "MANUAL", { id_movimiento: 1501 });
  advance(vehicleFlow, 4);
  vehicleFlow.remote.disconnectWss("Cambio de vehículo");
  assert.equal(vehicleFlow.engine.snapshot().armMotion, null);
  assert.equal(vehicleFlow.engine.snapshot().stopReason, "Cambio de vehículo");
});

test("DT04.9 conserva la concesión física observada sin detener el ciclo virtual", () => {
  const flow = createFlow();
  flow.publish(12, "MANUAL", { id_movimiento: 1203 });
  advance(flow, 3.1);
  assert.equal(flow.engine.snapshot().armMotion.commandCode, 12);
  assert.equal(flow.engine.snapshot().virtualCycleActive, true);
  assert.equal(flow.engine.snapshot().armLeaseRemaining, 0);
});

test("DT04.9 no convierte comandos de Voice/Demo en ciclos infinitos", () => {
  const flow = createFlow();
  flow.publish(12, "DEMO_VOZ", { id_movimiento: 1600, duracion_ms: 1000 });
  advance(flow, 1.1);
  assert.equal(flow.engine.snapshot().armMotion, null);
  assert.equal(flow.engine.snapshot().virtualCycleActive, false);
});

test("DT04.8 mantiene el sentido correcto de la torreta para códigos 9 y 10", () => {
  const flow = createFlow();
  flow.publish(9, "MANUAL", { id_movimiento: 900 });
  flow.engine.update(0.5);
  const left = flow.engine.snapshot().jointPose.J1;
  flow.publish(10, "MANUAL", { id_movimiento: 1000 });
  flow.engine.update(0.5);
  const right = flow.engine.snapshot().jointPose.J1;
  assert.ok(left > 0);
  assert.ok(right < left);
});
