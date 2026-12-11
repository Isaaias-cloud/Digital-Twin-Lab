import test from "node:test";
import assert from "node:assert/strict";
import { VirtualCommandEngine, SPEED_MODES } from "../src/commands.js";
import { createAuthorizedCatalog } from "../src/remote/catalog.js";
import { RemoteTwinSession } from "../src/remote/sync.js";

const vehicleId = 4;
const catalog = createAuthorizedCatalog([
  { id_comando: 40, id_vehiculo: vehicleId, codigo: 0, nombre: "DETENER", activo: true },
  { id_comando: 41, id_vehiculo: vehicleId, codigo: 1, nombre: "AVANZAR", activo: true },
  { id_comando: 45, id_vehiculo: vehicleId, codigo: 5, nombre: "ACTIVAR_RUIDO", activo: true },
  { id_comando: 46, id_vehiculo: vehicleId, codigo: 6, nombre: "VELOCIDAD", activo: true },
  { id_comando: 48, id_vehiculo: vehicleId, codigo: 8, nombre: "LUZ", activo: true },
], vehicleId);

class SimulatedWss {
  static instances = [];
  constructor() { this.readyState = 0; this.listeners = new Map(); SimulatedWss.instances.push(this); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  emit(type, value = {}) { this.listeners.get(type)?.(value); }
  close(code = 1000, reason = "local") { this.readyState = 3; this.emit("close", { code, reason }); }
}

function createFlow() {
  SimulatedWss.instances = [];
  const engine = new VirtualCommandEngine({ safetyTimeoutMs: 3000 });
  const remote = new RemoteTwinSession({
    WebSocketImpl: SimulatedWss,
    onCommand: (command, payload) => engine.dispatch(command.codigo, payload),
    onStop: (reason, options) => engine.dispatch(0, { reason, ...options }),
  });
  remote.attachSession({
    accessToken: "synthetic-token",
    vehicles: [{ id_vehiculo: vehicleId, nombre: "Simulada" }],
    selectedVehicleId: vehicleId,
    catalog,
  });
  const socket = SimulatedWss.instances.at(-1);
  socket.readyState = 1;
  socket.emit("open");
  const ids = { 0: 40, 1: 41, 5: 45, 6: 46, 8: 48 };
  const publish = (code, id, origin = "MANUAL") => socket.emit("message", {
    data: JSON.stringify({ event: "nuevo_movimiento", id_vehiculo: vehicleId, id_comando: ids[code], codigo: code, origen: origin, id_movimiento: id, entregado: false }),
  });
  return { engine, remote, socket, publish };
}

test("DT04.10 reproduce 5→0→5→0 sin alternar por duplicados", () => {
  const flow = createFlow();
  flow.publish(5, 501);
  flow.publish(0, 502);
  assert.equal(flow.engine.snapshot().noiseActive, true);
  flow.publish(5, 501);
  assert.equal(flow.engine.snapshot().noiseActive, true);
  flow.publish(5, 503);
  assert.equal(flow.engine.snapshot().noiseActive, false);
  flow.publish(0, 504);
  assert.equal(flow.engine.snapshot().noiseActive, false);
});

test("DT04.10 reproduce 6 y 8 como estados independientes persistentes", () => {
  const flow = createFlow();
  flow.publish(5, 510);
  flow.publish(0, 511);
  flow.publish(8, 512);
  flow.publish(0, 513);
  flow.publish(6, 514);
  flow.publish(0, 515);
  let state = flow.engine.snapshot();
  assert.equal(state.noiseActive, true);
  assert.equal(state.lightOn, true);
  assert.equal(state.speedModeIndex, 1);
  assert.equal(state.speed, SPEED_MODES[1].factor);

  flow.publish(8, 516);
  flow.publish(6, 517);
  state = flow.engine.snapshot();
  assert.equal(state.noiseActive, true);
  assert.equal(state.lightOn, false);
  assert.equal(state.speedModeIndex, 0);
  assert.equal(state.speed, SPEED_MODES[0].factor);
});

test("DT04.10 movimiento y DETENER no alteran los auxiliares", () => {
  const flow = createFlow();
  flow.publish(5, 520);
  flow.publish(8, 521);
  flow.publish(6, 522);
  flow.publish(1, 523);
  flow.engine.update(0.5);
  flow.publish(0, 524);
  const state = flow.engine.snapshot();
  assert.equal(state.movementActive, false);
  assert.equal(state.noiseActive, true);
  assert.equal(state.lightOn, true);
  assert.equal(state.speedModeIndex, 1);
});

test("DT04.10 pérdida de WSS detiene audio lógico y movimiento, sin replay al reconectar", () => {
  const flow = createFlow();
  flow.publish(5, 530);
  flow.publish(8, 531);
  flow.publish(1, 532);
  flow.socket.close(1006, "network");
  let state = flow.engine.snapshot();
  assert.equal(state.movementActive, false);
  assert.equal(state.noiseActive, false);
  assert.equal(state.lightOn, false);
  assert.equal(state.speedModeIndex, 0);
  assert.equal(flow.remote.state.virtual.status, "STOPPED");
  assert.equal(flow.engine.snapshot().lastCommand, "DETENER");
  flow.engine.update(1);
  assert.equal(flow.engine.snapshot().movementActive, false);
});
