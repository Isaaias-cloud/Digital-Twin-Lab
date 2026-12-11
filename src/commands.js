export const COMMAND_CATALOG = Object.freeze({
  0: "DETENER",
  1: "AVANZAR",
  2: "GIRAR_IZQUIERDA",
  3: "RETROCEDER",
  4: "GIRAR_DERECHA",
  5: "ACTIVAR_RUIDO",
  6: "VELOCIDAD",
  7: "DEMO",
  8: "LUZ",
  9: "GIRAR_PALA_IZQUIERDA",
  10: "GIRAR_PALA_DERECHA",
  11: "APAGAR",
  12: "MIRAR_ARRIBA",
  13: "MIRAR_ABAJO",
});

const NAME_TO_CODE = new Map(Object.entries(COMMAND_CATALOG).map(([code, name]) => [name, Number(code)]));
export const SPEED_MODES = Object.freeze([
  Object.freeze({ id: "MODO_1", label: "MODO 1", factor: 0.65 }),
  Object.freeze({ id: "MODO_2", label: "MODO 2", factor: 1 }),
]);

function codeOf(command) {
  if (typeof command === "number" || typeof command === "string" && /^\d+$/.test(command)) return Number(command);
  const name = String(command?.name ?? command?.nombre ?? "").trim().toUpperCase().replaceAll("-", "_").replaceAll(" ", "_");
  return NAME_TO_CODE.get(name) ?? null;
}

export class VirtualCommandEngine {
  constructor({ onStateChange, safetyTimeoutMs = 3000, jointLimits = {}, initialPose = {} } = {}) {
    this.onStateChange = onStateChange;
    this.safetyTimeoutMs = safetyTimeoutMs;
    this.jointLimits = jointLimits;
    this.initialPose = { ...initialPose };
    this.listeners = new Set();
    this.reset();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event = {}) {
    const snapshot = this.snapshot();
    this.onStateChange?.(snapshot, event);
    this.listeners.forEach((listener) => listener(snapshot, event));
  }

  snapshot() {
    return {
      ...this.state,
      motion: { ...this.state.motion },
      jointPose: { ...this.state.jointPose },
      armMotion: this.state.armMotion ? { ...this.state.armMotion } : null,
      unmapped: [...this.state.unmapped],
    };
  }

  reset() {
    this.state = {
      motion: { left: 0, right: 0 },
      speed: 0.65,
      speedModeIndex: 0,
      speedModeLabel: SPEED_MODES[0].label,
      lightOn: false,
      noiseActive: false,
      movementElapsed: 0,
      movementActive: false,
      jointPose: { ...this.initialPose },
      armMotion: null,
      armLeaseRemaining: 0,
      cycleRenewals: 0,
      cycleCount: 0,
      activeCommandCode: null,
      diagnosticCycle: false,
      virtualCycleActive: false,
      stopReason: "reset",
      cyclePhase: 0,
      cycleDirection: 1,
      lastCommand: "RESET",
      lastEvent: "Estado virtual restablecido",
      unmapped: [],
    };
    this.emit({ type: "reset" });
  }

  setSpeed(value) {
    this.state.speed = Math.min(1, Math.max(0, Number(value)));
    const modeIndex = SPEED_MODES.findIndex((mode) => Math.abs(mode.factor - this.state.speed) < 0.0001);
    this.state.speedModeIndex = modeIndex >= 0 ? modeIndex : null;
    this.state.speedModeLabel = modeIndex >= 0 ? SPEED_MODES[modeIndex].label : "PERSONALIZADA";
    this.state.lastEvent = `Velocidad virtual ${this.state.speedModeLabel} ${(this.state.speed * 100).toFixed(0)}%`;
    this.emit({ type: "speed" });
    return this.snapshot();
  }

  toggleSpeedMode() {
    const nextIndex = this.state.speedModeIndex === 1 ? 0 : 1;
    const mode = SPEED_MODES[nextIndex];
    this.state.speedModeIndex = nextIndex;
    this.state.speedModeLabel = mode.label;
    this.state.speed = mode.factor;
    this.state.lastEvent = `Velocidad virtual ${mode.label} ${(mode.factor * 100).toFixed(0)}%`;
    this.emit({ type: "speed-mode", mode: mode.id });
    return this.snapshot();
  }

  dispatch(command, payload = {}) {
    const code = codeOf(command);
    const name = COMMAND_CATALOG[code] ?? String(command?.name ?? command?.nombre ?? command ?? "DESCONOCIDO");
    if (code === null || code === undefined || !COMMAND_CATALOG[code]) {
      this.state.lastEvent = `Comando no reconocido: ${name}`;
      this.emit({ type: "ignored", code, name });
      return this.snapshot();
    }

    if (code === 0) return this.stop(payload.reason ?? "DETENER: movimiento cancelado", payload);
    if (code === 1) return this.startMotion(1, 1, name, payload);
    if (code === 2) return this.startMotion(-1, 1, name, payload);
    if (code === 3) return this.startMotion(-1, -1, name, payload);
    if (code === 4) return this.startMotion(1, -1, name, payload);
    if (code === 5) {
      this.state.noiseActive = !this.state.noiseActive;
      this.state.lastCommand = name;
      this.state.lastEvent = this.state.noiseActive ? "Ruido virtual activado" : "Ruido virtual desactivado";
      this.emit({ type: "noise", code, name });
      return this.snapshot();
    }
    if (code === 6) return payload.value === undefined && payload.speed === undefined ? this.toggleSpeedMode() : this.setSpeed(payload.value ?? payload.speed);
    if (code === 7) {
      this.state.lastCommand = name;
      this.state.lastEvent = "DEMO reservado; no se ejecuta una secuencia ficticia";
      this.emit({ type: "reserved", code, name });
      return this.snapshot();
    }
    if (code === 8) {
      this.state.lightOn = payload.on === undefined ? !this.state.lightOn : Boolean(payload.on);
      this.state.lastCommand = name;
      this.state.lastEvent = this.state.lightOn ? "Foco virtual encendido" : "Foco virtual apagado";
      this.emit({ type: "light", code, name });
      return this.snapshot();
    }
    if (code === 11) {
      this.state.lightOn = false;
      this.state.noiseActive = false;
      this.state.lastCommand = name;
      this.state.lastEvent = "Salidas auxiliares apagadas";
      this.emit({ type: "off", code, name });
      return this.snapshot();
    }
    // Three.js uses the opposite visual sign from the physical joystick
    // convention used by the catalog for turret left/right.
    if (code === 9 || code === 10) return this.startJ1Motion(code === 9 ? 1 : -1, name, payload);
    if (code === 12 || code === 13) return this.startCycleMotion(code === 12 ? 1 : -1, name, payload, code);
    return this.snapshot();
  }

  startMotion(left, right, name, payload = {}) {
    this.state.armMotion = null;
    this.state.armLeaseRemaining = 0;
    this.state.activeCommandCode = null;
    this.state.diagnosticCycle = false;
    this.state.virtualCycleActive = false;
    this.state.motion.left = left;
    this.state.motion.right = right;
    this.state.movementActive = true;
    this.state.movementElapsed = 0;
    this.state.lastCommand = name;
    this.state.lastEvent = name;
    this.state.durationRemaining = Number(payload.durationMs) > 0 ? Number(payload.durationMs) : null;
    this.emit({ type: "motion-start", code: codeOf(name), name });
    return this.snapshot();
  }

  stop(message = "Movimiento detenido", { resetAuxiliary = false } = {}) {
    this.state.motion.left = 0;
    this.state.motion.right = 0;
    this.state.movementActive = false;
    this.state.movementElapsed = 0;
    this.state.durationRemaining = null;
    // Keep the reached articulation. DETENER cancels velocity/trajectory,
    // never snaps J1-J4 back to the initial pose.
    this.state.armMotion = null;
    this.state.armLeaseRemaining = 0;
    this.state.activeCommandCode = null;
    this.state.diagnosticCycle = false;
    this.state.virtualCycleActive = false;
    if (resetAuxiliary) {
      this.state.noiseActive = false;
      this.state.lightOn = false;
      this.state.speedModeIndex = 0;
      this.state.speedModeLabel = SPEED_MODES[0].label;
      this.state.speed = SPEED_MODES[0].factor;
    }
    this.state.lastCommand = "DETENER";
    this.state.lastEvent = message;
    this.state.stopReason = message;
    this.emit({ type: "motion-stop", code: 0, name: "DETENER" });
    return this.snapshot();
  }

  update(deltaSeconds) {
    const delta = Math.min(Math.max(Number(deltaSeconds) || 0, 0), 0.1);
    if (this.state.movementActive) {
      this.state.movementElapsed += delta * 1000;
      if (this.state.durationRemaining !== null) this.state.durationRemaining -= delta * 1000;
      if (this.state.movementElapsed >= this.safetyTimeoutMs || this.state.durationRemaining !== null && this.state.durationRemaining <= 0) {
        this.stop("Movimiento detenido por límite temporal");
      }
    }
    if (this.state.armMotion) {
      if (!this.state.diagnosticCycle) this.state.armLeaseRemaining = Math.max(0, this.state.armLeaseRemaining - delta * 1000);
      if (!this.state.diagnosticCycle && !this.state.virtualCycleActive && this.state.armLeaseRemaining <= 0) {
        this.stop("Movimiento de pala detenido por expiración");
      } else if (this.state.armMotion.type === "j1") {
        this.state.jointPose.J1 = this.clampJoint("J1", this.state.jointPose.J1 + this.state.armMotion.direction * 36 * delta);
      } else if (this.state.armMotion.type === "cycle") {
        let nextPhase = this.state.cyclePhase + this.state.cycleDirection * 0.32 * delta;
        if (nextPhase >= 1) {
          nextPhase -= 1;
          this.state.cycleCount += 1;
        } else if (nextPhase < 0) {
          nextPhase += 1;
          this.state.cycleCount += 1;
        }
        this.state.cyclePhase = nextPhase;
        Object.assign(this.state.jointPose, poseAtCyclePhase(this.state.cyclePhase, this.initialPose, this.jointLimits));
      }
    }
    return { ...this.snapshot(), deltaSeconds: delta };
  }

  setJointPose(pose = {}) {
    for (const id of ["J1", "J2", "J3", "J4"]) {
      if (pose[id] !== undefined) this.state.jointPose[id] = this.clampJoint(id, pose[id]);
    }
    return this.snapshot();
  }

  clampJoint(id, value) {
    const definition = this.jointLimits[id];
    const number = Number(value);
    if (!Number.isFinite(number) || !definition?.limits_deg) return number;
    const [minimum, maximum] = definition.limits_deg;
    return Math.min(maximum, Math.max(minimum, number));
  }

  startJ1Motion(direction, name, payload = {}) {
    this.state.movementActive = false;
    this.state.motion.left = 0;
    this.state.motion.right = 0;
    this.state.armMotion = { type: "j1", direction };
    this.state.virtualCycleActive = false;
    this.state.armLeaseRemaining = leaseMs(payload, this.safetyTimeoutMs);
    this.state.activeCommandCode = direction < 0 ? 10 : 9;
    this.state.stopReason = null;
    this.state.lastCommand = name;
    this.state.lastEvent = `${name}: J1 activo`;
    this.emit({ type: "arm-start", code: direction < 0 ? 9 : 10, name });
    return this.snapshot();
  }

  startCycleMotion(direction, name, payload = {}, commandCode = codeOf(name)) {
    const virtualCycle = payload.virtualCycle === true;
    const continuing = this.state.armMotion?.type === "cycle" && this.state.armMotion.commandCode === commandCode;
    if (continuing) {
      // A renewal is a lease extension only. It must never select a new phase,
      // change direction, or reconstruct the pose from the current joints.
      this.state.armLeaseRemaining = leaseMs(payload, this.safetyTimeoutMs);
      this.state.virtualCycleActive = this.state.virtualCycleActive || virtualCycle;
      this.state.cycleRenewals += 1;
      this.state.lastCommand = name;
      this.state.lastEvent = `${name}: renovación de ciclo`;
      this.state.stopReason = null;
      this.emit({ type: "cycle-renewal", code: commandCode, name, phase: this.state.cyclePhase });
      return this.snapshot();
    }
    if (!continuing) this.state.cyclePhase = nearestCyclePhase(this.state.jointPose, this.initialPose, this.jointLimits);
    if (!continuing) this.state.cycleDirection = direction;
    this.state.movementActive = false;
    this.state.motion.left = 0;
    this.state.motion.right = 0;
    this.state.armMotion = { type: "cycle", commandCode, virtualCycle };
    this.state.armLeaseRemaining = leaseMs(payload, this.safetyTimeoutMs);
    this.state.cycleRenewals = 0;
    this.state.cycleCount = 0;
    this.state.activeCommandCode = commandCode;
    this.state.diagnosticCycle = false;
    this.state.virtualCycleActive = virtualCycle;
    this.state.stopReason = null;
    this.state.lastCommand = name;
    this.state.lastEvent = `${name}: ciclo J2-J4 activo`;
    this.emit({ type: "cycle-start", code: commandCode, name, continued: continuing });
    return this.snapshot();
  }

  startLocalCycle(direction = 1) {
    this.state.cyclePhase = nearestCyclePhase(this.state.jointPose, this.initialPose, this.jointLimits);
    this.state.cycleDirection = direction < 0 ? -1 : 1;
    this.state.movementActive = false;
    this.state.motion.left = 0;
    this.state.motion.right = 0;
    this.state.armMotion = { type: "cycle", commandCode: 12, localDiagnostic: true };
    this.state.armLeaseRemaining = Infinity;
    this.state.cycleRenewals = 0;
    this.state.cycleCount = 0;
    this.state.activeCommandCode = 12;
    this.state.diagnosticCycle = true;
    this.state.virtualCycleActive = false;
    this.state.stopReason = null;
    this.state.lastCommand = "CICLO_CONTINUO_LOCAL";
    this.state.lastEvent = "Ciclo continuo local de pala activo";
    this.emit({ type: "diagnostic-cycle-start", code: 12, name: this.state.lastCommand });
    return this.snapshot();
  }
}

function leaseMs(payload, fallback) {
  const duration = Number(payload?.durationMs);
  return Number.isFinite(duration) && duration > 0 ? Math.max(duration, 250) : fallback;
}

function smooth(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

function safePose(initialPose, limits) {
  const clamp = (id, value) => {
    const [minimum, maximum] = limits[id]?.limits_deg ?? [-Infinity, Infinity];
    return Math.min(maximum, Math.max(minimum, value));
  };
  const j2 = Number(initialPose.J2 ?? 55);
  const j3 = Number(initialPose.J3 ?? -110);
  const j4 = Number(initialPose.J4 ?? -35);
  return [
    { J2: clamp("J2", j2), J3: clamp("J3", j3), J4: clamp("J4", j4) },
    { J2: clamp("J2", 85), J3: clamp("J3", j3), J4: clamp("J4", j4 + 25) },
    { J2: clamp("J2", 85), J3: clamp("J3", -15), J4: clamp("J4", 35) },
    { J2: clamp("J2", 70), J3: clamp("J3", -15), J4: clamp("J4", 70) },
    { J2: clamp("J2", 32), J3: clamp("J3", -85), J4: clamp("J4", 0) },
  ];
}

function poseAtCyclePhase(phase, initialPose, limits) {
  const points = safePose(initialPose, limits);
  const segments = [0.18, 0.22, 0.16, 0.26, 0.18];
  let cursor = 0;
  for (let index = 0; index < segments.length; index += 1) {
    const end = cursor + segments[index];
    if (phase <= end || index === segments.length - 1) {
      const ratio = smooth((phase - cursor) / segments[index]);
      const from = points[index];
      const to = points[(index + 1) % points.length];
      return {
        J2: from.J2 + (to.J2 - from.J2) * ratio,
        J3: from.J3 + (to.J3 - from.J3) * ratio,
        J4: from.J4 + (to.J4 - from.J4) * ratio,
      };
    }
    cursor = end;
  }
  return { ...points.at(-1) };
}

function nearestCyclePhase(pose, initialPose, limits) {
  let bestPhase = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < 100; index += 1) {
    const phase = index / 100;
    const candidate = poseAtCyclePhase(phase, initialPose, limits);
    const distance = ["J2", "J3", "J4"].reduce((sum, id) => sum + (Number(pose[id] ?? 0) - candidate[id]) ** 2, 0);
    if (distance < bestDistance) { bestDistance = distance; bestPhase = phase; }
  }
  return bestPhase;
}
