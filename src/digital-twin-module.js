/**
 * Entry point reusable del Digital Twin.
 * Integrated mode is observador: recibe eventos del host y nunca publica ni
 * crea AuthSession/WSS propios.
 */

import { ExcavatorViewer } from './viewer.js';

const MODES = new Set(['independent', 'integrated']);

function catalogResolve(adapter, payload) {
  return adapter?.resolve?.({
    commandId: payload?.id_comando ?? payload?.registro?.id_comando,
    code: payload?.codigo ?? payload?.registro?.codigo,
    name: payload?.comando ?? payload?.nombre,
  }) ?? adapter?.resolveById?.(payload?.id_comando) ?? adapter?.resolveByCode?.(payload?.codigo);
}

function requireIntegrated(services) {
  for (const key of ['sessionContext', 'eventBus', 'catalogAdapter']) {
    if (!services?.[key]) throw new TypeError(`Digital Twin integrado requiere services.${key}`);
  }
}

export function createDigitalTwinModule({ mode = 'independent', services = null, options = {} } = {}) {
  if (!MODES.has(mode)) throw new TypeError(`Modo de Digital Twin no soportado: ${mode}`);
  if (mode === 'integrated') requireIntegrated(services);
  const module = {
    mode,
    eventsProvided: mode === 'integrated',
    mounted: false,
    active: false,
    root: null,
    container: null,
    viewer: null,
    eventUnsubscribe: null,
    vehicleId: null,
    catalog: null,
    sessionGeneration: 0,
    async mount(container) {
      if (!container?.appendChild || !container?.ownerDocument) throw new TypeError('Digital Twin requiere un contenedor DOM del host.');
      if (this.mounted) {
        if (this.container !== container && this.root) {
          if (typeof container.replaceChildren === 'function') container.replaceChildren(this.root);
          else container.appendChild(this.root);
          this.container = container;
          this.viewer?.resize?.();
        }
        return this;
      }
      this.container = container;
      this.root = container.ownerDocument.createElement('section');
      this.root.className = 'digital-twin-module';
      const canvasHost = container.ownerDocument.createElement('div');
      canvasHost.className = 'digital-twin-module__canvas';
      this.root.appendChild(canvasHost);
      container.appendChild(this.root);
      this.viewer = new ExcavatorViewer(this.root, {
        manifestUrl: options.manifestUrl,
        onProgress: options.onProgress,
        onVirtualState: options.onVirtualState,
      });
      await this.viewer.init();
      this.mounted = true;
      return this;
    },
    async activate() {
      if (!this.mounted) throw new Error('Digital Twin debe montarse antes de activarse.');
      if (this.active) return this;
      if (mode === 'integrated') {
        this.attachSession();
        this.eventUnsubscribe = services.eventBus.subscribe('*', (event) => this.handleHostEvent(event));
      }
      this.active = true;
      return this;
    },
    attachSession({ vehicleId = services?.sessionContext?.getSelectedVehicleId?.(), catalog = services?.catalogAdapter } = {}) {
      if (mode !== 'integrated') throw new Error('attachSession integrado no está disponible en modo independiente.');
      const nextVehicle = Number(vehicleId);
      if (!Number.isInteger(nextVehicle) || nextVehicle <= 0) throw new Error('Digital Twin requiere vehículo seleccionado.');
      if (!catalog) throw new Error('Digital Twin requiere catálogo adaptado.');
      this.vehicleId = nextVehicle;
      this.catalog = catalog;
      this.sessionGeneration = services.sessionContext.getGeneration();
      return Object.freeze({ vehicleId: this.vehicleId, catalog: this.catalog, eventsProvided: true });
    },
    ingestExternalEvent(event) {
      if (mode !== 'integrated') throw new Error('Los eventos externos solo están disponibles en modo integrado.');
      this.handleHostEvent({ event: event?.event ?? event?.type, payload: event, vehicleId: event?.id_vehiculo });
      return true;
    },
    handleHostEvent(event) {
      if (!event) return;
      const eventName = event.event ?? event.type ?? event.payload?.type;
      if (eventName === 'connectivity_changed') {
        const state = event.payload?.payload ?? event.payload ?? {};
        if (state.state === 'disconnected') this.viewer?.dispatchCommand(0, { reason: 'WSS host desconectado' });
        return;
      }
      if (['logout', 'invalidated', 'vehicle_changed'].includes(eventName)) {
        this.sessionGeneration += 1;
        this.viewer?.dispatchCommand(0, { reason: `Host: ${eventName}` });
        if (eventName === 'vehicle_changed') this.attachSession();
        return;
      }
      const payload = event.payload ?? event;
      if (payload?.id_vehiculo !== undefined && Number(payload.id_vehiculo) !== Number(this.vehicleId)) return;
      if (payload?.event === 'device_disconnected') this.viewer?.dispatchCommand(0, { reason: 'Dispositivo desconectado' });
      if (payload?.event !== 'nuevo_movimiento') return;
      const command = catalogResolve(this.catalog, payload);
      if (!command) return;
      const renewal = ['RENOVACION_MANUAL', 'RENOVACION'].includes(String(payload.origen ?? '').toUpperCase()) || payload.renovacion === true;
      const isManualCycle = ['MANUAL', 'RENOVACION_MANUAL'].includes(String(payload.origen ?? '').toUpperCase()) && [12, 13].includes(Number(command.codigo));
      this.viewer?.dispatchCommand(command.codigo, {
        durationMs: payload.duracion_ms,
        renewal,
        virtualCycle: isManualCycle,
        value: payload.valor_velocidad ?? payload.velocidad,
      });
    },
    stop(reason = 'Digital Twin detenido') { return this.viewer?.dispatchCommand(0, { reason }); },
    setAudioEnabled(enabled) { return this.viewer?.setAudioEnabled?.(Boolean(enabled)) ?? false; },
    audioDiagnostics() { return this.viewer?.audioDiagnostics?.() ?? null; },
    async deactivate(reason = 'Digital Twin desactivado') {
      if (!this.active) return;
      this.viewer?.dispatchCommand(0, { reason });
      this.eventUnsubscribe?.(); this.eventUnsubscribe = null;
      this.active = false;
    },
    async dispose() {
      await this.deactivate('Digital Twin liberado');
      this.viewer?.destroy(); this.viewer = null;
      if (this.root?.parentNode) this.root.parentNode.removeChild(this.root);
      this.root = null; this.container = null; this.mounted = false;
    },
  };
  return module;
}

export const createDigitalTwinModuleEntry = createDigitalTwinModule;
