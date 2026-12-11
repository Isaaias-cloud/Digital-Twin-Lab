export const API_BASE_URL = "https://api-iot-26.duckdns.org";

export class ApiError extends Error {
  constructor(message, { status = 0, details = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

function parseBody(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { detail: text }; }
}

function bindBrowserCallable(callable, owner = globalThis) {
  if (typeof callable !== "function") return callable;
  return (...args) => Reflect.apply(callable, owner, args);
}

export class ApiClient {
  constructor({ baseUrl = API_BASE_URL, fetchImpl = globalThis.fetch, timeoutMs = 8000, getAccessToken = () => null } = {}) {
    if (typeof fetchImpl !== "function") throw new TypeError("Fetch no disponible");
    this.baseUrl = String(baseUrl).replace(/\/$/, "");
    // window.fetch es una función nativa sensible a su receptor. La envoltura
    // también protege las inyecciones explícitas de `window.fetch` en el navegador.
    this.fetchImpl = bindBrowserCallable(fetchImpl, globalThis);
    this.timeoutMs = timeoutMs;
    this.getAccessToken = getAccessToken;
  }

  async request(path, { method = "GET", body, auth = true, signal } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    const abort = () => controller.abort();
    signal?.addEventListener?.("abort", abort, { once: true });
    try {
      const headers = { Accept: "application/json" };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const token = auth ? this.getAccessToken() : null;
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method, headers, signal: controller.signal,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const payload = parseBody(await response.text());
      if (!response.ok) throw new ApiError(`La API respondió HTTP ${response.status}`, { status: response.status, details: payload });
      return payload;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error?.name === "AbortError") throw new ApiError("Solicitud cancelada o agotó el tiempo");
      throw new ApiError("No se pudo comunicar con la API", { details: error?.message });
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener?.("abort", abort);
    }
  }

  health() { return this.request("/health", { auth: false }); }
  healthDb() { return this.request("/health/db", { auth: false }); }
  login(email, password) { return this.request("/auth/login", { method: "POST", auth: false, body: { email: String(email).trim(), password: String(password) } }); }
  refresh(refreshToken) { return this.request("/auth/refresh", { method: "POST", auth: false, body: { refresh_token: refreshToken } }); }
  logout(refreshToken) { return this.request("/auth/logout", { method: "POST", body: { refresh_token: refreshToken } }); }
  me() { return this.request("/auth/me"); }
  authorizedVehicles() { return this.request("/me/vehiculos"); }
  commands(vehicleId) { return this.request(`/comandos/vehiculo/${encodeURIComponent(vehicleId)}`); }
  state(vehicleId) { return this.request(`/estado/vehiculo/${encodeURIComponent(vehicleId)}`); }
}
