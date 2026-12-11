import { defineConfig } from "vite";

export default defineConfig(() => ({
  // Local preview is served at /; GitHub Actions sets the real Pages base.
  // VITE_BASE remains available for an explicit local production-path check.
  base: process.env.GITHUB_ACTIONS === "true"
    ? "/Digital-Twin-Lab/"
    : process.env.VITE_BASE || "/",
}));
