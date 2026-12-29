import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true, // fail instead of silently switching to 5174 (redirect URIs depend on 5173)
    proxy: {
      // Calls to /api/* are forwarded to the backend, so the browser sees same-origin requests.
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: false,
      },
    },
  },
});
