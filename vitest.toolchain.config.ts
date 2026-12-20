import { defineConfig } from "vitest/config";

// Tests that run the Dart SDK and headless Chrome (analyze, dart2js, dart2wasm, the runtime test), and tests
// that talk to the npm registry and pub.dev. They fail, never skip, when a tool is missing.
export default defineConfig({
  test: { include: ["test/toolchain/**/*.test.ts"], testTimeout: 600_000, hookTimeout: 600_000, fileParallelism: false },
});
