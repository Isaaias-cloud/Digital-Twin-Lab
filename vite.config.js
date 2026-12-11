import { defineConfig } from "vite";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const PAGES_PREFIX = "/Digital-Twin-Lab";

function collectFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = join(directory, entry.name);
    return entry.isDirectory() ? collectFiles(absolute) : [absolute];
  });
}

function staticModelAssets() {
  return {
    name: "copy-excavator-static-assets",
    apply: "build",
    generateBundle() {
      const sourceRoot = resolve(process.cwd(), "assets", "models", "excavator");
      for (const source of collectFiles(sourceRoot)) {
        const path = relative(sourceRoot, source).split(sep).join("/");
        this.emitFile({
          type: "asset",
          fileName: `assets/models/excavator/${path}`,
          source: readFileSync(source),
        });
      }
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        const original = request.url ?? "/";
        const [pathname, query] = original.split("?");
        if (pathname === PAGES_PREFIX || pathname.startsWith(`${PAGES_PREFIX}/`)) {
          const stripped = pathname.slice(PAGES_PREFIX.length) || "/";
          request.url = `${stripped}${query ? `?${query}` : ""}`;
        }
        next();
      });
    },
  };
}

export default defineConfig(() => ({
  // Local preview is served at /; GitHub Actions sets the real Pages base.
  // VITE_BASE remains available for an explicit local production-path check.
  base: process.env.GITHUB_ACTIONS === "true"
    ? "/Digital-Twin-Lab/"
    : process.env.VITE_BASE || "/",
  plugins: [staticModelAssets()],
}));
