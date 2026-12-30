import { defineConfig } from "vitest/config";

// Without the plugin of `vite.config.ts`: it would start the whole Worker
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
