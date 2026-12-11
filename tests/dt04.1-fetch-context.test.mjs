import test from "node:test";
import assert from "node:assert/strict";
import { ApiClient } from "../src/remote/api.js";
import { AuthSession } from "../src/remote/auth.js";
import { WssObserver } from "../src/remote/wss.js";

function strictNativeLikeCallable(implementation) {
  return function nativeLikeCallable(...args) {
    if (this !== globalThis) throw new TypeError("Illegal invocation");
    return implementation(...args);
  };
}

test("ApiClient conserva el contexto de fetch inyectado desde Window", async () => {
  const calls = [];
  const fetchImpl = strictNativeLikeCallable(async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
  });
  const api = new ApiClient({ baseUrl: "https://example.test", fetchImpl });

  await api.login("qa@example.invalid", "synthetic-only");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://example.test/auth/login");
  assert.equal(calls[0].options.method, "POST");
});

test("refresh, logout, health y catálogo comparten el cliente seguro", async () => {
  const paths = [];
  const fetchImpl = strictNativeLikeCallable(async (url) => {
    paths.push(new URL(url).pathname);
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
  });
  const api = new ApiClient({ baseUrl: "https://example.test", fetchImpl, getAccessToken: () => "synthetic-token" });

  await api.refresh("synthetic-refresh");
  await api.logout("synthetic-refresh");
  await api.health();
  await api.healthDb();
  await api.authorizedVehicles();
  await api.commands(7);
  await api.state(7);

  assert.deepEqual(paths, ["/auth/refresh", "/auth/logout", "/health", "/health/db", "/me/vehiculos", "/comandos/vehiculo/7", "/estado/vehiculo/7"]);
});

test("AuthSession y WssObserver conservan el contexto de temporizadores inyectados", () => {
  const scheduled = [];
  const schedule = strictNativeLikeCallable((callback, delay) => {
    scheduled.push({ callback, delay });
    return scheduled.length;
  });
  const cancelSchedule = strictNativeLikeCallable((id) => {
    scheduled[id - 1].cancelled = true;
  });
  const auth = new AuthSession({ api: {}, schedule, cancelSchedule });

  auth.setTokens({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 3600 });
  auth.clear();
  assert.equal(scheduled[0].cancelled, true);

  const observer = new WssObserver({
    vehicleId: 7,
    tokenProvider: () => "synthetic-token",
    WebSocketImpl: class {
      constructor() { throw new Error("synthetic socket failure"); }
    },
    schedule,
    cancelSchedule,
  });
  observer.setEnabled(true);
  assert.equal(observer.connect(), false);
  assert.equal(scheduled.length, 2);
});
