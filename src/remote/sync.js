import { ApiClient } from "./api.js";
import { AuthSession } from "./auth.js";
import { createAuthorizedCatalog, normalizeVehicles } from "./catalog.js";
import { WssObserver } from "./wss.js";

const OBSERVED_ONLY = new Set([7, 11]);
const PHYSICAL_EVENTS = new Set(["device_connected", "device_ready", "device_disconnected"]);

function now() { return new Date().toISOString(); }
function finite(value) { return Number.isFinite(Number(value)) ? Number(value) : null; }
function isRenewalEvent(event) {
  return ["RENOVACION_MANUAL", "RENOVACION"].includes(String(event?.origen ?? "").trim().toUpperCase())
    || event?.renovacion === true;
}

function isManualJoystickEvent(event) {
  return ["MANUAL", "RENOVACION_MANUAL"].includes(String(event?.origen ?? "").trim().toUpperCase());
}

export class RemoteTwinSession {
  constructor({ api, WebSocketImpl, onCommand = () => null, onStop = () => null, schedule, cancelSchedule, onStateChange = () => {} } = {}) {
    this.api = api ?? new ApiClient({ getAccessToken: () => this.auth?.getAccessToken() });
    this.listeners = new Set(); this.onCommand = onCommand; this.onStop = onStop; this.onStateChange = onStateChange;
    this.WebSocketImpl = WebSocketImpl; this.schedule = schedule; this.cancelSchedule = cancelSchedule;
    this.auth = new AuthSession({ api: this.api, schedule, cancelSchedule, onChange: (reason) => {
      if (reason === "tokens" && this.wss?.isOpen()) { this.wss.disconnect(true); this.wss.connect(); }
      this.emit({ type: "auth", reason });
    }, onExpired: (error) => this.handleExpired(error) });
    this.wss = null; this.externalToken = null; this.dedupe = new Set(); this.lastStopGeneration = -1;
    this.state = {
      authenticated: false, user: null, vehicles: [], selectedVehicle: null, catalog: null,
      api: "UNVERIFIED", rds: "UNVERIFIED", wss: "UNVERIFIED", physical: "UNKNOWN",
      lastCommand: null, virtual: { status: "STOPPED", lightOn: false }, events: [], feedback: "Sin sesión IoT",
    };
  }

  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  snapshot() { return { ...this.state, selectedVehicle: this.state.selectedVehicle && { ...this.state.selectedVehicle }, vehicles: [...this.state.vehicles], events: [...this.state.events], virtual: { ...this.state.virtual } }; }
  emit(event = {}) { const snapshot = this.snapshot(); this.onStateChange(snapshot, event); this.listeners.forEach((listener) => listener(snapshot, event)); }
  record(message, details = {}, type = "info") { this.state.events = [{ type, message, at: now(), details }, ...this.state.events].slice(0, 5); this.emit({ type: "event", message }); }

  async login(email, password) {
    this.state.feedback = "Iniciando sesión…"; this.emit({ type: "login-start" });
    try {
      await this.auth.login(email, password);
      this.state.authenticated = true; this.state.user = this.auth.profile;
      const [health, db, vehicles] = await Promise.allSettled([this.api.health(), this.api.healthDb(), this.api.authorizedVehicles()]);
      this.state.api = health.status === "fulfilled" ? "AVAILABLE" : "UNAVAILABLE";
      this.state.rds = db.status === "fulfilled" ? "CONNECTED" : "UNAVAILABLE";
      if (vehicles.status !== "fulfilled") throw vehicles.reason;
      this.state.vehicles = normalizeVehicles(vehicles.value);
      if (!this.state.vehicles.length) throw new Error("La sesión no tiene vehículos autorizados");
      await this.selectVehicle(this.state.vehicles[0].id_vehiculo);
      this.state.feedback = "Sesión autenticada; WSS observador conectándose";
      this.emit({ type: "login" });
      return this.snapshot();
    } catch (error) {
      this.disconnectWss(); this.externalToken = null; this.auth.clear();
      this.state.authenticated = false; this.state.user = null; this.state.feedback = error.message;
      this.emit({ type: "login-error", error });
      throw error;
    }
  }

  async selectVehicle(vehicleId) {
    const selected = this.state.vehicles.find((item) => Number(item.id_vehiculo) === Number(vehicleId));
    if (!selected) throw new Error("Vehículo no autorizado");
    this.disconnectWss(); this.dedupe.clear();
    this.state.selectedVehicle = selected;
    const [catalog, physical] = await Promise.all([this.api.commands(selected.id_vehiculo), this.api.state(selected.id_vehiculo).catch(() => null)]);
    this.state.catalog = createAuthorizedCatalog(catalog, selected.id_vehiculo);
    this.state.physical = physical?.conectado === true ? "CONNECTED" : physical?.conectado === false ? "DISCONNECTED" : "UNKNOWN";
    this.connectWss();
    this.emit({ type: "vehicle" });
    return this.snapshot();
  }

  attachSession({ accessToken, user = null, vehicles = [], selectedVehicleId = null, catalog = null, eventsProvided = false } = {}) {
    if (!accessToken) throw new Error("La sesión integrada requiere accessToken");
    this.disconnectWss(); this.externalToken = String(accessToken); this.state.authenticated = true; this.state.user = user;
    this.state.vehicles = normalizeVehicles(vehicles);
    const selected = this.state.vehicles.find((item) => Number(item.id_vehiculo) === Number(selectedVehicleId)) ?? this.state.vehicles[0];
    if (!selected || !catalog) throw new Error("La sesión integrada requiere vehículo y catálogo");
    this.state.selectedVehicle = selected;
    this.state.catalog = catalog.byCode ? catalog : createAuthorizedCatalog(catalog, selected.id_vehiculo);
    if (!eventsProvided) this.connectWss();
    this.state.feedback = eventsProvided ? "Sesión y eventos suministrados por la aplicación principal" : "Sesión suministrada por la aplicación principal";
    this.emit({ type: "attached" });
    return this.snapshot();
  }

  ingestExternalEvent(event) {
    if (!event || Number(event.id_vehiculo) !== Number(this.state.selectedVehicle?.id_vehiculo)) {
      this.record("Evento externo descartado: vehículo no seleccionado", { id_vehiculo: event?.id_vehiculo ?? null }, "warn");
      return false;
    }
    this.handleWssEvent({ ...event, known: event.known ?? true, generation: "external" });
    return true;
  }

  connectWss() {
    if (!this.state.selectedVehicle || !this.state.catalog) return false;
    this.wss = new WssObserver({
      vehicleId: this.state.selectedVehicle.id_vehiculo,
      tokenProvider: () => this.externalToken ?? this.auth.getAccessToken(),
      WebSocketImpl: this.WebSocketImpl,
      schedule: this.schedule, cancelSchedule: this.cancelSchedule,
      onEvent: (event) => this.handleWssEvent(event),
      onState: (state) => this.handleWssState(state),
      onExpired: (error) => this.handleExpired(error),
    });
    this.wss.setEnabled(true); return this.wss.connect();
  }

  disconnectWss(reason = "WSS desconectado") {
    const active = this.state.virtual.status !== "STOPPED";
    const hasSession = Boolean(this.state.authenticated || this.state.selectedVehicle);
    this.wss?.disconnect(true);
    this.wss = null;
    this.state.wss = "UNVERIFIED";
    if ((active || hasSession) && this.state.virtual.status !== "STOPPED") this.stopSimulation(reason);
    else if (hasSession) this.onStop?.(reason, { resetAuxiliary: true });
  }

  handleWssState(event) {
    this.state.wss = event.state === "online" ? "AUTHENTICATED" : event.state.toUpperCase();
    if (["closed", "error", "reconnecting", "invalid-event"].includes(event.state)) this.stopSimulation(`WSS ${event.state}`);
    this.emit({ type: "wss", event });
  }

  handleExpired(error) {
    this.state.feedback = "La sesión expiró; se detuvo la reproducción virtual";
    this.stopSimulation("Sesión expirada");
    this.auth.clear(); this.externalToken = null; this.state.authenticated = false; this.state.wss = "UNVERIFIED";
    this.record("Sesión IoT expirada", { status: error?.code ?? error?.status ?? 0 }, "warn");
  }

  handleWssEvent(event) {
    if (!event.known) { this.record(`Evento WSS desconocido: ${event.event}`, event, "warn"); return; }
    if (PHYSICAL_EVENTS.has(event.event)) {
      this.state.physical = event.event === "device_disconnected" ? "DISCONNECTED" : event.event === "device_ready" ? "READY" : "CONNECTED";
    }
    this.record(`Recibido ${event.event}`, { origen: event.origen ?? null, id_comando: event.id_comando ?? null }, "info");
    if (event.event !== "nuevo_movimiento") return;
    const renewal = isRenewalEvent(event);
    const key = event.id_ejecucion ?? event.id_movimiento ?? event.id_evento ?? event.id_historial ?? null;
    // A renewal from the main frontend is a new WSS publication without a new
    // movement identifier. Immutable movement identifiers are still deduped;
    // renewals must reach the engine so they extend the active lease.
    if (key !== null && !renewal) {
      const dedupeKey = `${event.id_vehiculo}:${key}`;
      if (this.dedupe.has(dedupeKey)) { this.record("Evento duplicado omitido", { key }, "info"); return; }
      this.dedupe.add(dedupeKey); if (this.dedupe.size > 500) this.dedupe.delete(this.dedupe.values().next().value);
    }
    this.applyMovement(event);
  }

  applyMovement(event) {
    const renewal = isRenewalEvent(event);
    const catalog = this.state.catalog;
    const command = catalog?.resolveById(event.id_comando) ?? catalog?.resolveByCode(event.codigo) ?? catalog?.resolveByName(event.comando ?? event.nombre);
    this.state.lastCommand = { received: event, command, at: now(), origin: event.origen ?? "DESCONOCIDO", physicalDelivery: event.entregado ?? null };
    if (!command) { this.record("Comando recibido fuera del catálogo autorizado", event, "warn"); this.emit({ type: "command-unresolved" }); return; }
    if (!command.activo || OBSERVED_ONLY.has(command.codigo)) { this.record(`${command.nombre}: recibido, solo observación`, { codigo: command.codigo }, "warn"); this.emit({ type: "command-observed-only" }); return; }
    const durationMs = finite(event.duracion_ms) ?? undefined;
    const speed = finite(event.velocidad ?? event.speed ?? event.valor_velocidad);
    const payload = durationMs ? { durationMs } : {};
    if (renewal) payload.renewal = true;
    if ((command.codigo === 12 || command.codigo === 13) && isManualJoystickEvent(event)) payload.virtualCycle = true;
    if (command.codigo === 6 && speed !== null) payload.value = speed > 1 ? speed / 100 : speed;
    const simulated = this.onCommand(command, payload);
    if (simulated) this.state.virtual = {
      status: simulated.movementActive || simulated.armMotion ? "SIMULATING" : "STOPPED",
      lightOn: Boolean(simulated.lightOn),
      lastEvent: simulated.lastEvent,
    };
    this.record(`${renewal ? "Renovado" : "Simulado"} ${command.nombre}`, {
      codigo: command.codigo, duracion_ms: durationMs, velocidad: speed, renovacion: renewal,
    }, "info");
    this.emit({ type: renewal ? "command-renewed" : "command-simulated", command, renewal });
  }

  stopSimulation(reason) {
    if (this.lastStopGeneration === this.wss?.generation && this.state.virtual.status === "STOPPED") return;
    this.lastStopGeneration = this.wss?.generation ?? -1;
    const stopped = this.onStop?.(reason, { resetAuxiliary: true });
    this.state.virtual = { status: "STOPPED", lightOn: Boolean(stopped?.lightOn), lastEvent: reason };
  }

  async logout() {
    this.disconnectWss(); this.externalToken = null;
    await this.auth.logout().catch(() => {});
    this.state = { authenticated: false, user: null, vehicles: [], selectedVehicle: null, catalog: null, api: "UNVERIFIED", rds: "UNVERIFIED", wss: "UNVERIFIED", physical: "UNKNOWN", lastCommand: null, virtual: { status: "STOPPED", lightOn: false }, events: [], feedback: "Sesión cerrada" };
    this.onStop?.("Sesión cerrada", { resetAuxiliary: true }); this.emit({ type: "logout" });
  }
}
