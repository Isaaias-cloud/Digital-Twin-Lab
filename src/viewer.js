import { WebGLRenderer } from "three";
import { loadManifest } from "./manifest.js";
import { GeometryLoader } from "./geometryLoader.js";
import { ExcavatorModel, createHydraulicEndpointFactories } from "./model.js";
import { HydraulicSystem } from "./hydraulics.js";
import { createScene } from "./scene.js";
import { createCamera, frameObject } from "./camera.js";
import { VirtualCommandEngine } from "./commands.js";
import { TrackAnimator } from "./tracks.js";
import { VirtualLight } from "./lighting.js";
import { MotionSystem } from "./motion.js";
import { ExcavatorAudio } from "./audio.js";

export class ExcavatorViewer {
  constructor(container, options = {}) {
    this.container = container;
    this.options = options;
    this.canvasHost = container.querySelector("#viewer-canvas") ?? container;
    this.disposed = false;
    this.audio = new ExcavatorAudio();
  }

  async init() {
    this.manifest = await loadManifest(this.options.manifestUrl);
    this.scene = createScene();
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: Boolean(this.options.preserveDrawingBuffer),
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = 2;
    this.renderer.outputColorSpace = "srgb";
    this.renderer.toneMapping = 4;
    this.renderer.toneMappingExposure = 1.08;
    this.canvasHost.appendChild(this.renderer.domElement);
    const progress = this.options.onProgress ?? (() => {});
    const geometryLoader = new GeometryLoader(progress);
    this.geometries = await geometryLoader.loadAll(this.manifest.components);
    this.geometryLoader = geometryLoader;
    this.model = new ExcavatorModel(this.manifest, this.geometries).build();
    this.model.onPoseChange = () => this.updateHydraulics();
    this.scene.add(this.model.root);
    this.trackAnimator = new TrackAnimator(this.model.refs.tracks);
    this.virtualLight = new VirtualLight(this.manifest, this.model.refs.turret);
    this.commandEngine = new VirtualCommandEngine({
      initialPose: this.model.pose,
      jointLimits: this.manifest.joints,
      onStateChange: (state, event) => this.options.onVirtualState?.(state, event),
    });
    this.motion = new MotionSystem({ root: this.model.root, tracks: this.trackAnimator, light: this.virtualLight });
    this.hydraulics = new HydraulicSystem().build();
    // Hydraulics follow the same assembly transform as the moving upper
    // structure. Their endpoints are converted to this parent's local frame
    // by HydraulicSystem, avoiding a second root transform.
    this.model.root.add(this.hydraulics.group);
    this.endpointFactories = createHydraulicEndpointFactories();
    this.updateHydraulics();
    ({ camera: this.camera, controls: this.controls } = createCamera(this.renderer.domElement));
    frameObject(this.camera, this.controls, this.model.root);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.canvasHost);
    this.resize();
    this.lastTime = performance.now();
    this.animate();
    return this;
  }

  updateHydraulics() {
    if (this.hydraulics && this.model) this.hydraulics.update(this.endpointFactories, this.model.refs);
  }

  setJoint(id, value) {
    this.model?.setJoint(id, value);
    this.commandEngine?.setJointPose(this.model?.pose);
    this.updateHydraulics();
  }

  dispatchCommand(command, payload = {}) {
    return this.commandEngine?.dispatch(command, payload);
  }

  async toggleNoise() {
    const state = this.dispatchCommand(5);
    if (state?.noiseActive) {
      try {
        await this.unlockAudio();
      } catch {
        // Browser autoplay restrictions must not break the command state.
      }
    }
    return state;
  }

  startLocalCycle(direction = 1) {
    return this.commandEngine?.startLocalCycle(direction);
  }

  stopLocalCycle() {
    return this.commandEngine?.stop("Ciclo continuo local detenido");
  }

  async unlockAudio() {
    return this.audio.unlock();
  }

  async setAudioEnabled(enabled) {
    if (!enabled) {
      this.audio.setActive(false);
      return true;
    }
    const unlocked = await this.unlockAudio();
    if (unlocked) this.audio.setActive(true);
    return unlocked;
  }

  audioDiagnostics() {
    return this.audio.diagnostics();
  }

  setSpeed(value) {
    return this.commandEngine?.setSpeed(value);
  }

  setLight(value) {
    return this.commandEngine?.dispatch(8, { on: value });
  }

  resetPoseAndView() {
    this.commandEngine?.reset();
    this.motion?.reset();
    this.model?.resetPose();
    this.commandEngine?.setJointPose(this.model?.pose);
    if (this.camera && this.controls) frameObject(this.camera, this.controls, this.model.root);
    this.updateHydraulics();
  }

  resize() {
    if (!this.renderer || !this.camera) return;
    const width = Math.max(this.canvasHost.clientWidth, 1);
    const height = Math.max(this.canvasHost.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  animate() {
    if (this.disposed) return;
    this.animationFrame = requestAnimationFrame(() => this.animate());
    const now = performance.now();
    const delta = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;
    const snapshot = this.commandEngine?.update(delta);
    if (snapshot) {
      this.motion?.update(snapshot, delta);
      this.audio?.setActive(snapshot.noiseActive);
      this.model?.applyPose(snapshot.jointPose);
      // The root transform is inherited by the hydraulic group, while joint
      // updates still need a fresh endpoint solve in the same frame.
      this.updateHydraulics();
    }
    this.controls?.update();
    this.renderer?.render(this.scene, this.camera);
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver?.disconnect();
    this.controls?.dispose();
    this.hydraulics?.dispose();
    this.trackAnimator?.dispose();
    this.virtualLight?.dispose();
    this.audio?.dispose();
    this.model?.dispose();
    this.geometryLoader?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    this.scene?.clear();
  }
}
