import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Only for vite-node (the .ts files in scripts/: run-eval, record-live-runs, check-smoke, shots, kit-shots): it reads this file,
// not vitest.config.ts, and without the "@" alias it cannot load lib files that import "@/lib/...". Next.js does
// not use it, and vitest uses vitest.config.ts instead.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
});
