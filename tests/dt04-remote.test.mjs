import test from "node:test";
import assert from "node:assert/strict";
import { ApiClient } from "../src/remote/api.js";
import { AuthSession } from "../src/remote/auth.js";
import { createAuthorizedCatalog } from "../src/remote/catalog.js";
import { WssObserver } from "../src/remote/wss.js";
import { RemoteTwinSession } from "../src/remote/sync.js";
import { VirtualCommandEngine } from "../src/commands.js";

function response(payload, status = 200) { return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) }; }

test("API client uses the documented read/auth endpoints and no movement POST", async () => {
  const requests = [];
  const api = new ApiClient({
    getAccessToken: () => "access-token",
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return response(url.endsWith("/auth/login") ? { access_token: "a", refresh_token: "r", expires_in: 900 } : []);
    },
  });
  await api.login("user@example.invalid", "secret-only-test");
  await api.authorizedVehicles();
  await api.commands(4);
  assert.deepEqual(requests.map(({ url }) => new URL(url).pathname), ["/auth/login", "/me/vehiculos", "/comandos/vehiculo/4"]);
  assert.equal(requests.some(({ url }) => url.includes("/vehiculos/4/comando")), false);
  assert.equal(requests[0].init.method, "POST");
  assert.equal(requests[1].init.headers.Authorization, "Bearer access-token");
});

test("auth session refreshes in memory and clears credentials on logout", async () => {
  const calls = [];
  const timers = [];
  const api = {
    async login() { calls.push("login"); return { access_token: "a1", refresh_token: "r1", expires_in: 900 }; },
    async me() { calls.push("me"); return { email: "user@example.invalid" }; },
    async refresh(token) { calls.push(`refresh:${token}`); return { access_token: "a2", refresh_token: "r2", expires_in: 900 }; },
    async logout(token) { calls.push(`logout:${token}`); },
  };
  const session = new AuthSession({ api, schedule: (fn, delay) => { timers.push({ fn, delay }); return timers.length; }, cancelSchedule: () => {} });
  await session.login("user@example.invalid", "secret-only-test");
  await session.refresh();
  await session.logout();
  assert.deepEqual(calls, ["login", "me", "refresh:r1", "logout:r2"]);
  assert.equal(session.isAuthenticated(), false);
  assert.equal(session.getAccessToken(), null);
});

test("authorized catalog resolves server IDs without inventing IDs", () => {
  const catalog = createAuthorizedCatalog([
    { id_comando: 41, id_vehiculo: 4, codigo: 0, nombre: "DETENER", activo: true },
    { id_comando: 42, id_vehiculo: 4, codigo: 1, nombre: "AVANZAR", activo: true },
  ], 4);
  assert.equal(catalog.resolveByCode(1).id_comando, 42);
  assert.equal(catalog.resolveById(42).nombre, "AVANZAR");
  assert.equal(catalog.resolveByCode(4), null);
});

class FakeWebSocket {
  static instances = [];
  constructor(url) { this.url = url; this.readyState = 0; this.listeners = new Map(); FakeWebSocket.instances.push(this); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  emit(type, value = {}) { this.listeners.get(type)?.(value); }
  close(code = 1000, reason = "") { this.readyState = 3; this.emit("close", { code, reason }); }
}

test("WSS authenticates with JWT, prevents duplicate sockets and accepts known/unknown events", () => {
  const events = []; const states = [];
  const observer = new WssObserver({ vehicleId: 4, tokenProvider: () => "jwt-test", WebSocketImpl: FakeWebSocket, onEvent: (event) => events.push(event), onState: (state) => states.push(state) });
  observer.setEnabled(true);
  assert.equal(observer.connect(), true);
  assert.equal(observer.connect(), false);
  const socket = FakeWebSocket.instances.at(-1);
  assert.match(socket.url, /\/ws\/vehiculo\/4\?token=jwt-test/);
  socket.readyState = 1; socket.emit("open");
  socket.emit("message", { data: JSON.stringify({ event: "nuevo_movimiento", id_vehiculo: 4, codigo: 1 }) });
  socket.emit("message", { data: JSON.stringify({ event: "evento_futuro", id_vehiculo: 4 }) });
  assert.deepEqual(events.map((event) => event.event), ["nuevo_movimiento", "evento_futuro"]);
  assert.equal(events[1].known, false);
  assert.equal(states.some((state) => state.state === "online"), true);
});

test("remote sync reproduces commands with physical device off and stops on WSS loss", async () => {
  FakeWebSocket.instances = [];
  const engine = new VirtualCommandEngine({ safetyTimeoutMs: 3000 });
  const calls = [];
  const api = {
    async login() { return { access_token: "a", refresh_token: "r", expires_in: 900 }; },
    async me() { return { email: "user@example.invalid" }; },
    async health() { return {}; }, async healthDb() { return {}; },
    async authorizedVehicles() { return [{ id_vehiculo: 4, vehiculo_nombre: "Prueba" }]; },
    async commands() { return [{ id_comando: 101, id_vehiculo: 4, codigo: 0, nombre: "DETENER", activo: true }, { id_comando: 102, id_vehiculo: 4, codigo: 1, nombre: "AVANZAR", activo: true }, { id_comando: 111, id_vehiculo: 4, codigo: 11, nombre: "APAGAR", activo: true }]; },
    async state() { return { id_vehiculo: 4, conectado: false }; },
    async logout() { calls.push("logout"); },
  };
  const remote = new RemoteTwinSession({ api, WebSocketImpl: FakeWebSocket, onCommand: (command, payload) => { calls.push(["simulate", command.id_comando]); return engine.dispatch(command.codigo, payload); }, onStop: () => engine.dispatch(0) });
  await remote.login("user@example.invalid", "secret-only-test");
  const socket = FakeWebSocket.instances.at(-1); socket.readyState = 1; socket.emit("open");
  socket.emit("message", { data: JSON.stringify({ event: "estado_actual", id_vehiculo: 4, codigo: 1 }) });
  assert.equal(engine.snapshot().movementActive, false);
  const movement = { event: "nuevo_movimiento", id_vehiculo: 4, id_movimiento: 77, id_comando: 102, codigo: 1, origen: "VOZ", entregado: false, duracion_ms: 700 };
  socket.emit("message", { data: JSON.stringify(movement) });
  socket.emit("message", { data: JSON.stringify(movement) });
  assert.equal(engine.snapshot().movementActive, true);
  assert.equal(calls.filter((call) => Array.isArray(call) && call[0] === "simulate").length, 1);
  socket.emit("message", { data: JSON.stringify({ event: "nuevo_movimiento", id_vehiculo: 4, id_movimiento: 78, id_comando: 111, codigo: 11, origen: "CONTROL" }) });
  assert.equal(calls.filter((call) => Array.isArray(call) && call[0] === "simulate").length, 1);
  socket.emit("close", { code: 1006, reason: "network" });
  assert.equal(engine.snapshot().movementActive, false);
  assert.equal(remote.state.physical, "DISCONNECTED");
  await remote.logout();
  assert.deepEqual(calls.filter((call) => typeof call === "string"), ["logout"]);
});

test("integrated mode can ingest supplied events without opening another WSS", () => {
  const engine = new VirtualCommandEngine();
  const remote = new RemoteTwinSession({
    WebSocketImpl: class ForbiddenWebSocket { constructor() { throw new Error("no debe abrir WSS"); } },
    onCommand: (command, payload) => engine.dispatch(command.codigo, payload),
    onStop: () => engine.dispatch(0),
  });
  const catalog = createAuthorizedCatalog([
    { id_comando: 1, id_vehiculo: 4, codigo: 0, nombre: "DETENER", activo: true },
    { id_comando: 2, id_vehiculo: 4, codigo: 1, nombre: "AVANZAR", activo: true },
  ], 4);
  remote.attachSession({ accessToken: "provided-token", user: { email: "integrated@example.invalid" }, vehicles: [{ id_vehiculo: 4, nombre: "Integrado" }], selectedVehicleId: 4, catalog, eventsProvided: true });
  assert.equal(remote.ingestExternalEvent({ event: "nuevo_movimiento", id_vehiculo: 4, id_movimiento: 1, id_comando: 2, origen: "MOTION" }), true);
  assert.equal(engine.snapshot().movementActive, true);
});
