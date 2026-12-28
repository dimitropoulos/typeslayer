import { defineConfig } from "vitest/config";

// Without the plugins of `vite.config.ts`: they would connect to Cloudflare
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
