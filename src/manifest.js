const BASE_URL = import.meta.env?.BASE_URL ?? "/";

export function assetUrl(path) {
  const normalized = String(path).replace(/^\/+/, "");
  const base = BASE_URL.endsWith("/") ? BASE_URL : `${BASE_URL}/`;
  return `${base}${normalized}`;
}

export async function loadManifest(url = assetUrl("assets/models/excavator/manifest.json")) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`No se pudo cargar el manifiesto (${response.status}).`);
  }
  return response.json();
}

export function componentMap(manifest) {
  return new Map(manifest.components.map((component) => [component.id, component]));
}

export function jointDefinitions(manifest) {
  return Object.entries(manifest.joints).map(([id, definition]) => ({ id, ...definition }));
}
