export const KNOWN_EVENTS = Object.freeze([
  "estado_actual", "nuevo_movimiento", "device_connected", "device_disconnected", "device_ready",
  "estado_ack", "telemetria_dispositivo", "error", "auto_stop", "demo_stop", "demo_remota_comando",
  "renovacion_autorizacion", "handshake_ack",
]);

function readyStateName(value) { return ({ 0: "CONNECTING", 1: "OPEN", 2: "CLOSING", 3: "CLOSED" })[Number(value)] ?? "UNKNOWN"; }

export class WssObserver {
  constructor({ baseUrl = "wss://api-iot-26.duckdns.org", vehicleId, tokenProvider, WebSocketImpl = globalThis.WebSocket, schedule = setTimeout, cancelSchedule = clearTimeout, maxAttempts = 6, onEvent = () => {}, onState = () => {}, onExpired = () => {} } = {}) {
    this.baseUrl = String(baseUrl).replace(/\/$/, "");
    this.vehicleId = Number(vehicleId);
    this.tokenProvider = tokenProvider;
    this.WebSocketImpl = WebSocketImpl;
    // Mantener el contexto de Window para temporizadores inyectados durante la
    // reconexión, igual que en autenticación.
    this.schedule = (...args) => Reflect.apply(schedule, globalThis, args);
    this.cancelSchedule = (...args) => Reflect.apply(cancelSchedule, globalThis, args); this.maxAttempts = maxAttempts;
    this.onEvent = onEvent; this.onState = onState; this.onExpired = onExpired;
    this.socket = null; this.generation = 0; this.reconnectTimer = null; this.attempt = 0; this.enabled = false;
  }

  url() { return `${this.baseUrl}/ws/vehiculo/${encodeURIComponent(this.vehicleId)}?token=${encodeURIComponent(this.tokenProvider?.() ?? "")}`; }
  isOpen() { return this.socket?.readyState === 1; }
  setVehicle(vehicleId) { this.disconnect(true); this.vehicleId = Number(vehicleId); return this.vehicleId; }
  setEnabled(value) { this.enabled = Boolean(value); if (!this.enabled) this.disconnect(); return this.enabled; }

  state(state, details = {}) { this.onState({ state, vehicleId: this.vehicleId, generation: this.generation, readyState: this.socket?.readyState ?? 3, readyStateName: readyStateName(this.socket?.readyState ?? 3), attempt: this.attempt, ...details }); }

  connect() {
    if (!this.enabled) { this.state("blocked", { reason: "WSS requiere sesión y habilitación explícitas" }); return false; }
    if (this.socket && this.socket.readyState !== 3) return false;
    if (this.reconnectTimer !== null) { this.cancelSchedule(this.reconnectTimer); this.reconnectTimer = null; }
    const token = this.tokenProvider?.();
    if (!token) { this.state("error", { reason: "JWT ausente" }); return false; }
    if (typeof this.WebSocketImpl !== "function") throw new Error("WebSocket no disponible");
    const generation = ++this.generation;
    this.state("connecting", { generation });
    let socket;
    try { socket = new this.WebSocketImpl(this.url()); } catch (error) {
      this.state("error", { reason: "No se pudo crear el WebSocket", detail: error?.message });
      this.scheduleReconnect(); return false;
    }
    this.socket = socket;
    socket.addEventListener?.("open", () => { if (generation !== this.generation) return; this.attempt = 0; this.state("online", { generation }); });
    socket.addEventListener?.("message", (event) => { if (generation === this.generation) this.handle(event.data, generation); });
    socket.addEventListener?.("error", () => { if (generation === this.generation) this.state("error", { reason: "Error de transporte" }); });
    socket.addEventListener?.("close", (event) => {
      if (generation !== this.generation) return;
      const code = Number(event?.code ?? 0);
      this.socket = null;
      this.state("closed", { code, reason: String(event?.reason ?? "").slice(0, 160) });
      if ([4401, 4403].includes(code)) this.onExpired({ code });
      else if (code !== 4409) this.scheduleReconnect();
    });
    return true;
  }

  handle(raw, generation = this.generation) {
    let payload;
    try { payload = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { this.state("invalid-event", { reason: "JSON inválido" }); return false; }
    if (!payload || typeof payload !== "object" || typeof payload.event !== "string" || Number(payload.id_vehiculo) !== this.vehicleId) {
      this.state("invalid-event", { reason: "Envelope inválido o vehículo no autorizado" }); return false;
    }
    this.onEvent({ ...payload, known: KNOWN_EVENTS.includes(payload.event), generation });
    return true;
  }

  scheduleReconnect() {
    if (!this.enabled || this.reconnectTimer !== null || this.attempt >= this.maxAttempts) return;
    const delayMs = Math.min(1000 * 2 ** this.attempt, 15000);
    this.attempt += 1;
    this.state("reconnecting", { delayMs, attempt: this.attempt });
    this.reconnectTimer = this.schedule(() => { this.reconnectTimer = null; this.connect(); }, delayMs);
  }

  disconnect(silent = false) {
    this.generation += 1;
    if (this.reconnectTimer !== null) this.cancelSchedule(this.reconnectTimer);
    this.reconnectTimer = null;
    const socket = this.socket; this.socket = null;
    try { socket?.close?.(1000, "cierre local"); } catch { /* cierre idempotente */ }
    if (!silent) this.state("closed", { reason: "Cierre local" });
  }
}
