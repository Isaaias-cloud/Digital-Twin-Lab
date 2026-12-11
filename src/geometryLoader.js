import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { convertGeometry } from "./coordinates.js";
import { assetUrl } from "./manifest.js";

export class GeometryLoader {
  constructor(onProgress = () => {}) {
    this.loader = new STLLoader();
    this.cache = new Map();
    this.onProgress = onProgress;
  }

  load(component) {
    if (!this.cache.has(component.stl)) {
      const promise = this.loader.loadAsync(assetUrl(component.stl)).then((geometry) => {
        convertGeometry(geometry);
        this.onProgress(component.id);
        return geometry;
      });
      this.cache.set(component.stl, promise);
    }
    return this.cache.get(component.stl);
  }

  async loadAll(components) {
    const entries = await Promise.all(components.map(async (component) => [component.id, await this.load(component)]));
    return new Map(entries);
  }

  dispose() {
    for (const geometryPromise of this.cache.values()) {
      geometryPromise.then((geometry) => geometry.dispose()).catch(() => {});
    }
    this.cache.clear();
  }
}
