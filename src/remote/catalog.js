export function createAuthorizedCatalog(payload, vehicleId) {
  const items = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(items)) throw new TypeError("Catálogo inválido");
  const byCode = new Map();
  const byId = new Map();
  const byName = new Map();
  for (const raw of items) {
    const id = Number(raw?.id_comando);
    const code = Number(raw?.codigo);
    const name = String(raw?.nombre ?? raw?.comando ?? "").trim().toUpperCase();
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(code) || code < 0 || code > 13 || !name) continue;
    if (raw?.id_vehiculo !== undefined && raw?.id_vehiculo !== null && Number(raw.id_vehiculo) !== Number(vehicleId)) continue;
    const command = Object.freeze({
      id_comando: id, id_vehiculo: Number(vehicleId), codigo: code, nombre: name,
      activo: raw?.activo !== false, descripcion: raw?.descripcion ?? null,
    });
    byCode.set(code, command); byId.set(id, command); byName.set(name, command);
  }
  if (!byCode.has(0)) throw new Error("El catálogo autorizado no contiene DETENER");
  return Object.freeze({
    byCode, byId, byName, list: () => [...byId.values()],
    resolveByCode: (code) => byCode.get(Number(code)) ?? null,
    resolveById: (id) => byId.get(Number(id)) ?? null,
    resolveByName: (name) => byName.get(String(name ?? "").trim().toUpperCase()) ?? null,
  });
}

export function normalizeVehicles(payload) {
  if (!Array.isArray(payload)) throw new TypeError("Lista de vehículos inválida");
  return payload.filter((item) => Number(item?.id_vehiculo) > 0).map((item) => ({
    id_vehiculo: Number(item.id_vehiculo),
    nombre: String(item.vehiculo_nombre ?? item.nombre ?? `Vehículo ${item.id_vehiculo}`),
    estado: String(item.estado ?? "SIN_VERIFICAR"),
  }));
}
