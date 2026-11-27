import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const daemon = process.env.APEX_DAEMON ?? "127.0.0.1:8765";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": `http://${daemon}`,
      "/ws": { target: `ws://${daemon}`, ws: true },
    },
  },
  test: {
    environment: "node",
  },
} as Parameters<typeof defineConfig>[0]);
