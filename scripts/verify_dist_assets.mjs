import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const dist = join(root, "dist");
const manifestPath = join(dist, "assets", "models", "excavator", "manifest.json");

assert.ok(existsSync(dist), "Falta dist; ejecuta npm run build primero.");
assert.ok(existsSync(manifestPath), `Falta el manifiesto en ${manifestPath}`);
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
assert.equal(manifest.components.length, 17, "El manifiesto debe contener 17 componentes.");

for (const component of manifest.components) {
  const file = join(dist, ...component.stl.split("/"));
  assert.ok(existsSync(file), `Falta el STL referenciado: ${component.stl}`);
  assert.ok(statSync(file).size > 84, `STL vacío o inválido: ${component.stl}`);
}

const modelRoot = join(dist, "assets", "models", "excavator");
for (const required of ["manifest.json", "assembled_preview.stl", "assembled_preview.png"]) {
  assert.ok(existsSync(join(modelRoot, required)), `Falta recurso del modelo: ${required}`);
}

function containsMp3(directory) {
  return readdirSync(directory, { withFileTypes: true }).some((entry) => {
    const file = join(directory, entry.name);
    return entry.isDirectory() ? containsMp3(file) : entry.name.toLowerCase() === "excavator-engine.mp3";
  });
}

assert.equal(containsMp3(dist), false, "El MP3 privado no debe aparecer en dist.");
const index = readFileSync(join(dist, "index.html"), "utf8");
if (process.env.GITHUB_ACTIONS === "true" || process.env.VITE_BASE === "/Digital-Twin-Lab/") {
  assert.match(index, /\/Digital-Twin-Lab\//, "El build de Pages debe usar su prefijo real.");
}

console.log(`dist verificado: manifiesto + ${manifest.components.length} STL + preview; MP3 ausente.`);
