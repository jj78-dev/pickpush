import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["{src,supabase}/**/*.test.ts"],
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
