import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiTarget = process.env.VITE_API_TARGET || "http://127.0.0.1:8787";
const proxy = {
  "/api": { target: apiTarget, changeOrigin: true },
  "/uploads": { target: apiTarget, changeOrigin: true },
};

export default defineConfig({
  plugins: [react()],
  server: { host: "0.0.0.0", port: 3000, proxy },
  preview: { host: "0.0.0.0", port: 3000, proxy },
});
