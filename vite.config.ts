import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Only for vite-node (scripts/run-eval.ts, scripts/record-live-runs.ts, scripts/kit-shots.ts): it reads this file,
// not vitest.config.ts, and without the "@" alias it cannot load lib files that import "@/lib/...". Next.js does
// not use it, and vitest uses vitest.config.ts instead.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
});
