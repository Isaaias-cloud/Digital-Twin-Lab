import { jointDefinitions } from "./manifest.js";

const JOINT_LABELS = { J1: "J1 · Torreta", J2: "J2 · Pluma", J3: "J3 · Brazo", J4: "J4 · Cucharón" };

export function mountValidationPanel({ manifest, onJointChange, onReset, onCommand, onSpeed, onLightToggle, onStop, onNoiseToggle, onSpeedModeToggle, onAudioUnlock, onLocalCycleStart, onLocalCycleStop }) {
  const container = document.querySelector("#joint-controls");
  container.replaceChildren();
  const inputs = new Map();
  for (const joint of jointDefinitions(manifest)) {
    const row = document.createElement("label");
    row.className = "joint-control";
    const label = document.createElement("span");
    label.className = "joint-control__label";
    label.innerHTML = `<span>${JOINT_LABELS[joint.id] ?? joint.id}</span><output>${joint.initial_deg}°</output>`;
    const input = document.createElement("input");
    input.type = "range";
    input.min = joint.limits_deg[0];
    input.max = joint.limits_deg[1];
    input.step = "1";
    input.value = joint.initial_deg;
    input.setAttribute("aria-label", `${JOINT_LABELS[joint.id] ?? joint.id}, grados`);
    input.addEventListener("input", () => {
      label.querySelector("output").value = `${input.value}°`;
      onJointChange(joint.id, Number(input.value));
    });
    row.append(label, input);
    container.append(row);
    inputs.set(joint.id, input);
  }
  document.querySelector("#reset-view").addEventListener("click", () => {
    onReset();
    for (const joint of jointDefinitions(manifest)) {
      const input = inputs.get(joint.id);
      input.value = joint.initial_deg;
      input.previousElementSibling.querySelector("output").value = `${joint.initial_deg}°`;
    }
    const speed = document.querySelector("#virtual-speed");
    speed.value = "0.65";
    document.querySelector("#speed-value").value = "65%";
    const light = document.querySelector("#light-toggle");
    light.setAttribute("aria-pressed", "false");
    light.textContent = "Foco apagado";
    light.classList.remove("is-on");
    document.querySelector("#audio-unlock")?.replaceChildren("Activar audio local");
    document.querySelector("#noise-toggle")?.replaceChildren("Ruido virtual");
    document.querySelector("#speed-mode-toggle")?.replaceChildren("Cambiar modo");
  });

  for (const button of document.querySelectorAll("[data-command]")) {
    const command = Number(button.dataset.command);
    const start = (event) => {
      event.preventDefault();
      button.classList.add("is-active");
      onCommand(command);
    };
    const stop = () => {
      button.classList.remove("is-active");
      onStop();
    };
    button.addEventListener("pointerdown", start);
    button.addEventListener("pointerup", stop);
    button.addEventListener("pointercancel", stop);
    button.addEventListener("pointerleave", stop);
  }

  const speed = document.querySelector("#virtual-speed");
  speed.addEventListener("input", () => {
    document.querySelector("#speed-value").value = `${Math.round(Number(speed.value) * 100)}%`;
    onSpeed(Number(speed.value));
  });
  document.querySelector("#stop-command").addEventListener("click", () => onStop());
  document.querySelector("#light-toggle").addEventListener("click", () => onLightToggle());
  document.querySelector("#noise-toggle")?.addEventListener("click", onNoiseToggle);
  document.querySelector("#speed-mode-toggle")?.addEventListener("click", onSpeedModeToggle);
  document.querySelector("#audio-unlock")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    const ready = await onAudioUnlock?.();
    button.textContent = ready ? "Audio activado" : "Audio no disponible";
    button.classList.toggle("is-on", Boolean(ready));
    button.disabled = false;
  });
  document.querySelector("#local-cycle-start")?.addEventListener("click", onLocalCycleStart);
  document.querySelector("#local-cycle-stop")?.addEventListener("click", onLocalCycleStop);
}

export function setStatus(text, kind = "ready") {
  const status = document.querySelector("#load-status");
  status.textContent = text;
  status.dataset.kind = kind;
}

export function updateValidationState(state) {
  if (!state) return;
  const status = document.querySelector("#command-status");
  if (status) status.textContent = state.lastEvent;
  const localStart = document.querySelector("#local-cycle-start");
  const localStop = document.querySelector("#local-cycle-stop");
  if (localStart) localStart.classList.toggle("is-active", Boolean(state.diagnosticCycle));
  if (localStop) localStop.disabled = !state.diagnosticCycle;
  const light = document.querySelector("#light-toggle");
  if (light) {
    light.textContent = state.lightOn ? "Foco encendido" : "Foco apagado";
    light.setAttribute("aria-pressed", String(state.lightOn));
    light.classList.toggle("is-on", state.lightOn);
  }
  const noise = document.querySelector("#noise-state");
  if (noise) noise.textContent = `Ruido: ${state.noiseActive ? "activado" : "desactivado"}`;
  const noiseButton = document.querySelector("#noise-toggle");
  if (noiseButton) {
    noiseButton.textContent = state.noiseActive ? "Ruido activado" : "Ruido virtual";
    noiseButton.classList.toggle("is-on", Boolean(state.noiseActive));
  }
  const speed = document.querySelector("#speed-state");
  if (speed) speed.textContent = `Velocidad: ${state.speedModeLabel ?? "PERSONALIZADA"} · ${Math.round(Number(state.speed ?? 0) * 100)}%`;
  const speedButton = document.querySelector("#speed-mode-toggle");
  if (speedButton) speedButton.textContent = `Cambiar modo · ${state.speedModeLabel ?? "PERSONALIZADA"}`;
  const lightState = document.querySelector("#light-state");
  if (lightState) lightState.textContent = `Luz: ${state.lightOn ? "encendida" : "apagada"}`;
}
