import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { checkArchiveContents } from "../../src/archive.ts";
import { buildLibrary, type BuildResult } from "../../src/build.ts";
import { loadRepository } from "../../src/config.ts";
import { devGenerator } from "../../src/generator.ts";
import { sha256Hex } from "../../src/npm.ts";
import { readTarGz } from "../../src/tarball.ts";

/**
 * The three launch libraries through the whole pipeline: the real npm tarballs (fetched and verified), the
 * generator, the archive, every check of the bar, and the two builds. Needs network, Dart, Chrome, and the local
 * generator build in BINDINGS_DEV_GENERATOR (the tarball `npm pack` makes of the generator's repository).
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const tarball = process.env.BINDINGS_DEV_GENERATOR;
const out = mkdtempSync(join(realpathSync(tmpdir()), "bindings-pipeline-"));
const results = new Map<string, BuildResult>();
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("the launch libraries", () => {
  test("a local generator build is given", () => {
    expect(tarball, "set BINDINGS_DEV_GENERATOR to the tarball of the local generator build").toBeTruthy();
  });

  for (const name of ["bindgen_h3_js", "bindgen_types_leaflet", "bindgen_types_matter_js"]) {
    test(`${name} builds, passes every check, and rebuilds byte for byte`, async () => {
      const library = loadRepository(root).libraries.find((item) => item.name === name)!;
      const cache = join(root, ".cache");
      mkdirSync(cache, { recursive: true });
      const result = await buildLibrary(library, {
        repoRoot: root,
        outDir: out,
        generator: await devGenerator(tarball!, cache),
        fetch: { cacheDir: join(cache, "npm") },
        env: { ...process.env, PUB_CACHE: join(cache, "pub") },
      });
      results.set(name, result);
      const { record } = result;
      expect(record.builds[0]).toBe(record.builds[1]);
      expect(record.builds[0]).toBe(record.archive.sha256);
      expect(sha256Hex(readFileSync(result.archivePath))).toBe(record.archive.sha256);
      expect(Object.values(record.checks)).toEqual(Array(8).fill("passed"));
      expect(Object.keys(record.checks)).toEqual(["integrity", "license", "archive-contents", "reproducible", "dart-analyze", "dart2js", "dart2wasm", "runtime"]);
      expect(await checkArchiveContents(readFileSync(result.archivePath))).toContain("pubspec.yaml");
    });
  }

  test("a local generator's builds are marked not publishable, and the README says so", async () => {
    for (const [, result] of results) {
      expect(result.record.publishable).toBe(false);
      expect(result.record.notPublishableBecause).toEqual(["built with a local generator (D-52)"]);
      expect(result.record.generator.mode).toBe("dev");
      const files = await readTarGz(readFileSync(result.archivePath), { check: "archive-contents" });
      expect(Buffer.from(files.get("README.md")!.data).toString()).toMatch(/^> This is a development build/);
    }
  });

  test("Leaflet carries the bindings of the geojson typings it imports, and both licence texts", async () => {
    const result = results.get("bindgen_types_leaflet")!;
    const files = await readTarGz(readFileSync(result.archivePath), { check: "archive-contents" });
    expect([...files.keys()]).toContain("lib/geojson/index.dart");
    const license = Buffer.from(files.get("LICENSE")!.data).toString();
    expect(license).toContain("@types/leaflet 1.9.23 (MIT)");
    expect(license).toContain("@types/geojson 7946.0.16 (MIT)");
  });

  test("h3-js carries its NOTICE file with the Apache licence", async () => {
    const files = await readTarGz(readFileSync(results.get("bindgen_h3_js")!.archivePath), { check: "archive-contents" });
    expect(Buffer.from(files.get("LICENSE")!.data).toString()).toContain("NOTICE file of h3-js 4.5.0");
  });
});
