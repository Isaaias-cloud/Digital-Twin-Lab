import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const modelRoot = join(root, "assets", "models", "excavator");

test("DT05 source assets expose all manifest STL references", () => {
  const manifest = JSON.parse(readFileSync(join(modelRoot, "manifest.json"), "utf8"));
  assert.equal(manifest.components.length, 17);
  for (const component of manifest.components) {
    assert.ok(existsSync(join(root, component.stl)), component.stl);
  }
  assert.ok(existsSync(join(root, "public", "favicon.svg")));
});
