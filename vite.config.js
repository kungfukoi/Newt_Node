import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const clientPort = Number(process.env.VITE_CLIENT_PORT || 5176);
const apiPort = Number(process.env.VITE_API_PORT || process.env.PORT || 3336);
const controlApiPort = Number(process.env.VITE_CONTROL_API_PORT || process.env.NEWTNODE_CONTROL_PORT || apiPort + 1);
const apiTarget = `http://127.0.0.1:${apiPort}`;
const controlApiTarget = `http://127.0.0.1:${controlApiPort}`;

const apiProxy = {
  "/api/system": controlApiTarget,
  "/api/saved-workflows": controlApiTarget,
  "/api": apiTarget,
  "/uploads": apiTarget,
  "/outputs": apiTarget,
  "/external-outputs": apiTarget,
  "/workflow-assets": apiTarget
};

export default defineConfig({
  plugins: [react()],
  build: {
    // Open windows may still request hashed chunks from the previous build.
    emptyOutDir: false,
    rollupOptions: {
      input: process.env.NEWTNODE_STATS_DEMO === "1" ? { app: "index.html", statsDemo: "stats-demo.html" } : undefined,
      output: {
        manualChunks(id) {
          const moduleId = id.replace(/\\/g, "/");
          if (!moduleId.includes("/node_modules/")) return undefined;
          if (
            moduleId.includes("/node_modules/react/") ||
            moduleId.includes("/node_modules/react-dom/") ||
            moduleId.includes("/node_modules/scheduler/")
          ) return "vendor-react";
          // Draft recovery needs this codec at startup, not the 3D engine.
          // Keep it shared with Three's loaders without preloading their chunk.
          if (moduleId.endsWith("/node_modules/three/examples/jsm/libs/fflate.module.js")) return "vendor-draft-codec";
          if (moduleId.includes("/three/")) return "vendor-three";
          if (moduleId.includes("/lucide-react/") || moduleId.includes("/lucide-static/")) return "vendor-icons";
          return "vendor";
        }
      }
    }
  },
  server: {
    host: "127.0.0.1",
    port: clientPort,
    proxy: apiProxy
  },
  preview: {
    host: "127.0.0.1",
    port: clientPort,
    proxy: apiProxy
  }
});
