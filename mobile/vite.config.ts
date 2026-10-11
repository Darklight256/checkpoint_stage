import { defineConfig } from "vite";

// Relative base so assets resolve inside the Capacitor Android webview.
export default defineConfig({
  base: "./",
  build: { outDir: "dist", emptyOutDir: true },
});
