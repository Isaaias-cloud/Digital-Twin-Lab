import test from 'node:test';
import assert from 'node:assert/strict';
import { createDigitalTwinModule } from '../src/digital-twin-module.js';

function services() {
  const context = { getSelectedVehicleId: () => 4, getGeneration: () => 2 };
  return {
    sessionContext: context,
    eventBus: { subscribe: () => () => {} },
    catalogAdapter: {
      resolve: ({ code }) => code === 12 ? { id: 2, code: 12, name: 'MIRAR_ARRIBA' } : null,
    },
  };
}

test('Digital Twin integrated es observador y no crea WSS/AuthSession al importar', () => {
  const injected = services();
  const module = createDigitalTwinModule({ mode: 'integrated', services: injected });
  assert.equal(module.eventsProvided, true);
  assert.equal(module.mounted, false);
  assert.equal(module.viewer, null);
  assert.deepEqual(module.attachSession(), { vehicleId: 4, catalog: injected.catalogAdapter, eventsProvided: true });
});

test('Digital Twin no admite publicación desde su entrypoint', () => {
  const module = createDigitalTwinModule({ mode: 'integrated', services: services() });
  assert.equal(typeof module.publish, 'undefined');
  assert.equal(typeof module.ingestExternalEvent, 'function');
});

test('Digital Twin expone audio virtual sin convertirlo en un comando de movimiento', async () => {
  const module = createDigitalTwinModule({ mode: 'integrated', services: services() });
  const calls = [];
  module.viewer = {
    setAudioEnabled: async (enabled) => { calls.push(enabled); return enabled; },
    audioDiagnostics: () => ({ desiredActive: true }),
  };
  assert.equal(await module.setAudioEnabled(true), true);
  assert.equal(await module.setAudioEnabled(false), false);
  assert.deepEqual(calls, [true, false]);
  assert.deepEqual(module.audioDiagnostics(), { desiredActive: true });
});

test('Digital Twin reubica el mismo visor sin crear otra sesión', async () => {
  const module = createDigitalTwinModule({ mode: 'integrated', services: services() });
  const firstSlot = { appendChild() {}, ownerDocument: {} };
  const secondSlot = { ownerDocument: {}, appendChild() {}, replaceChildren(node) { this.child = node; } };
  const root = { parentNode: firstSlot };
  let resized = 0;
  module.mounted = true;
  module.container = firstSlot;
  module.root = root;
  module.viewer = { resize: () => { resized += 1; } };
  await module.mount(secondSlot);
  assert.equal(module.container, secondSlot);
  assert.equal(secondSlot.child, root);
  assert.equal(resized, 1);
});
