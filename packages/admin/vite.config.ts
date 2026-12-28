import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(() => {
  return {
    plugins: [react(), cloudflare()],
    clearScreen: false,
    server: {
      port: 1994,
      strictPort: true,
    },
  };
});
