import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { prerender } from "./prerender";

export default defineConfig({
  plugins: [react(), prerender(), cloudflare()],
  clearScreen: false,
  server: {
    port: 1997,
    strictPort: true,
  },
});
