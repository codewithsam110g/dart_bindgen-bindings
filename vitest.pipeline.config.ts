import { defineConfig } from "vitest/config";

// The three launch libraries through the whole pipeline, against the local generator build
// (set BINDINGS_DEV_GENERATOR to the tarball `npm pack` made of the generator).
export default defineConfig({
  test: { include: ["test/pipeline/**/*.test.ts"], testTimeout: 1_800_000, hookTimeout: 1_800_000, fileParallelism: false },
});
