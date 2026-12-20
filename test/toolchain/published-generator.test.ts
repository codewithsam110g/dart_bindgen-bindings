import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { buildLibrary } from "../../src/build.ts";
import { parseLibrary } from "../../src/config.ts";
import { generatorAlias, publishedGenerator } from "../../src/generator.ts";
import { assertPublishable } from "../../src/repository.ts";
import { tempDir } from "../helpers.ts";
import { toolchainEnv } from "./support.ts";

/**
 * The path CI takes: a generator installed from the lockfile under an alias, and a build that is marked
 * publishable. dart_bindgen 2.0.0 is not published yet, so this uses 1.1.1, the release the alias in
 * package.json stands in with; the mechanism is the same for any version.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const work = tempDir();
afterAll(() => work.cleanup());

describe("a build with a published generator", () => {
  test("the alias name is the version with its dots turned into underscores", () => {
    expect(generatorAlias("2.0.0")).toBe("dart_bindgen_2_0_0");
    expect(generatorAlias("1.1.1")).toBe("dart_bindgen_1_1_1");
  });

  test("a version that is not installed is refused with what to do about it", () => {
    expect(() => publishedGenerator(root, "9.9.9")).toThrow(/dart_bindgen 9\.9\.9 is not installed.*"dart_bindgen_9_9_9": "npm:dart_bindgen@9\.9\.9"/);
  });

  test("the installed package has to be the version the alias names", () => {
    const generator = publishedGenerator(root, "1.1.1");
    expect(generator.mode).toBe("published");
    expect(generator.reportedVersion).toBe("1.1.1");
  });

  test("h3-js builds with it, passes every check, and the record is publishable and passes the release guard", async () => {
    const source = join(root, "libraries", "bindgen_h3_js");
    const dir = join(work.path, "library");
    mkdirSync(dir, { recursive: true });
    cpSync(join(source, "runtime"), join(dir, "runtime"), { recursive: true });
    const config = JSON.parse(readFileSync(join(source, "library.json"), "utf8")) as { generator: { version: string } };
    config.generator.version = "1.1.1"; // the published generator that exists today
    const library = parseLibrary(JSON.stringify(config), "library.json", dir);

    const out = join(work.path, "out");
    const result = await buildLibrary(library, {
      repoRoot: root,
      outDir: out,
      generator: publishedGenerator(root, "1.1.1"),
      fetch: { cacheDir: join(root, ".cache", "npm") },
      env: toolchainEnv(),
    });
    expect(result.record.generator).toMatchObject({ mode: "published", version: "1.1.1", reportedVersion: "1.1.1" });
    expect(result.record.publishable, result.record.notPublishableBecause.join("; ")).toBe(true);
    expect(result.record.builds[0]).toBe(result.record.builds[1]);
    expect(() => assertPublishable([result.recordPath])).not.toThrow();
  });
});
