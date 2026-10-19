import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Victory Volcano frontend — built locally and its static output committed
// into the parent repo (va-client-tracker) as phd.html + phd_assets/, per
// that repo's per-feature-asset-folder convention (see its other
// games/<name>_assets/ folders). `base` must match where those assets are
// actually served from at the repo root.
export default defineConfig({
  base: "/phd_assets/",
  plugins: [react()],
  server: {
    port: 5173,
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
