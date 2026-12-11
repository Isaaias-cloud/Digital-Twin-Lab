import "./styles.css";
import { ExcavatorViewer } from "./viewer.js";
import { mountValidationPanel, setStatus, updateValidationState } from "./ui.js";
import { RemoteTwinSession } from "./remote/sync.js";
import { mountRemotePanel, renderRemoteState } from "./remote/ui.js";

const host = document.querySelector("#viewer");
const componentCount = document.querySelector("#component-count");

async function start() {
  const viewer = new ExcavatorViewer(host, {
    onProgress: (componentId) => setStatus(`Cargando ${componentId}…`, "loading"),
    onVirtualState: (state) => updateValidationState(state),
  });
  window.__DT02_VIEWER__ = viewer;
  await viewer.init();
  mountValidationPanel({
    manifest: viewer.manifest,
    onJointChange: (id, value) => viewer.setJoint(id, value),
    onReset: () => viewer.resetPoseAndView(),
    onCommand: (code) => viewer.dispatchCommand(code),
    onSpeed: (value) => viewer.setSpeed(value),
    onLightToggle: () => viewer.dispatchCommand(8),
    onStop: (reason, options = {}) => viewer.dispatchCommand(0, { reason, resetAuxiliary: options.resetAuxiliary }),
    onNoiseToggle: () => viewer.toggleNoise(),
    onSpeedModeToggle: () => viewer.dispatchCommand(6),
    onAudioUnlock: () => viewer.unlockAudio(),
    onLocalCycleStart: () => viewer.startLocalCycle(1),
    onLocalCycleStop: () => viewer.stopLocalCycle(),
  });
  const remote = new RemoteTwinSession({
    onCommand: (command, payload) => viewer.dispatchCommand(command.codigo, payload),
    onStop: (reason, options = {}) => viewer.dispatchCommand(0, { reason, resetAuxiliary: options.resetAuxiliary }),
  });
  remote.subscribe((state) => renderRemoteState(state));
  window.__DT04_REMOTE__ = remote;
  mountRemotePanel({ controller: remote });
  componentCount.textContent = `${viewer.manifest.components.length} componentes · STL directo`;
  setStatus("Listo para validar", "ready");
}

start().catch((error) => {
  console.error(error);
  setStatus("Error de carga", "error");
  const fatal = document.querySelector("#fatal-error");
  fatal.hidden = false;
  fatal.textContent = `No se pudo iniciar el visor: ${error.message}`;
});
