import { defineConfig } from "vitest/config";

// Fast tests: no network, no Dart, no browser. `pnpm test` runs these.
export default defineConfig({
  test: { include: ["test/unit/**/*.test.ts"], testTimeout: 30_000 },
});
