import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const sharedDir = fileURLToPath(new URL("../shared", import.meta.url));

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    // Code used by both web apps lives in ../shared (see shared/package.json).
    alias: { "@shared": sharedDir },
    // ../shared has no node_modules; resolve its imports from this app.
    dedupe: ["react", "react-dom", "axios", "socket.io-client"],
  },
  server: { port: 5174, strictPort: true, fs: { allow: [".", sharedDir] } },
});
