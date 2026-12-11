import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifest = JSON.parse(await readFile(resolve(root, "assets/models/excavator/manifest.json"), "utf8"));

test("DT02 manifest exposes 17 STL components and four joints", () => {
  assert.equal(manifest.components.length, 17);
  assert.deepEqual(Object.keys(manifest.joints).sort(), ["J1", "J2", "J3", "J4"]);
  assert.equal(manifest.coordinate_system.point_conversion, "three = [openscad.x, openscad.z, -openscad.y]");
});

test("all manifest STL paths exist", async () => {
  for (const component of manifest.components) {
    await access(resolve(root, component.stl));
  }
});

test("shared track meshes are instanced on both sides", () => {
  assert.deepEqual(manifest.tracks.left.shared_meshes, ["track_frame", "track_wheels", "track_links"]);
  assert.deepEqual(manifest.tracks.right.shared_meshes, manifest.tracks.left.shared_meshes);
});
