import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { VirtualLight } from "../src/lighting.js";
import { ExcavatorAudio } from "../src/audio.js";

const manifest = {
  lighting: {
    virtual_spot: {
      position_scad: [-30, 13, 35.125],
      target_scad: [-30, 13, 20],
      frame: "turret-local",
      base_radius_mm: 1.6,
    },
  },
};

test("DT04.11 cambia únicamente el lente del foco", () => {
  const parent = new Group();
  const bodyMaterial = new MeshStandardMaterial({ color: 0xff9609, emissive: 0x001122, emissiveIntensity: 0.07 });
  const body = new Mesh(new BoxGeometry(10, 10, 10), bodyMaterial);
  parent.add(body);
  const light = new VirtualLight(manifest, parent);
  assert.deepEqual(light.lens.position.toArray().map((value) => Number(value.toFixed(3))), [-30, 35.125, -13]);
  assert.equal(light.lens.geometry.parameters.radiusTop, 1.6);
  const originalBodyColor = bodyMaterial.emissive.getHex();
  const originalBodyIntensity = bodyMaterial.emissiveIntensity;

  light.setOn(true);
  assert.equal(light.lensMaterial.emissive.getHex(), 0xffd27a);
  assert.equal(light.lensMaterial.emissiveIntensity, 3.4);
  assert.equal(bodyMaterial.emissive.getHex(), originalBodyColor);
  assert.equal(bodyMaterial.emissiveIntensity, originalBodyIntensity);

  light.setOn(false);
  assert.equal(light.lensMaterial.emissive.getHex(), 0);
  assert.equal(bodyMaterial.emissive.getHex(), originalBodyColor);
  light.dispose();
  body.geometry.dispose();
  bodyMaterial.dispose();
});

test("DT04.11 el audio informa fallback seguro sin API nativa", async () => {
  const audio = new ExcavatorAudio();
  assert.equal(await audio.unlock(), false);
  assert.equal(audio.diagnostics().sourceMode, "synthesized");
  assert.equal(audio.diagnostics().outputConnected, false);
  audio.dispose();
});
