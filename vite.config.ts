import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => {
  const e2e = mode === "e2e";
  return {
    root: resolve("src/renderer"),
    base: "./",
    define: { __CAMERIN_PLATFORM__: JSON.stringify(e2e ? "web" : "tauri") },
    build: {
      outDir: resolve(e2e ? "dist/renderer-e2e" : "dist/renderer"),
      assetsDir: "bundle",
      emptyOutDir: true,
      sourcemap: true,
    },
    server: { host: "127.0.0.1", port: 5173, strictPort: true },
  };
});
