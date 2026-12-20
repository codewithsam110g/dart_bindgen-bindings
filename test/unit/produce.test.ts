import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { createArchive } from "../../src/archive.ts";
import { assertNoAncestorNodeModules, buildTwice, checkReproducible, produceArchive, type BuildOptions } from "../../src/build.ts";
import { CheckFailure } from "../../src/errors.ts";
import { sha512Integrity } from "../../src/npm.ts";
import { MIT_TEXT, fakeGenerator, fixtureLibrary, fixturePackage, registryFor, tempDir, typingsPackage, GPL_TEXT } from "../helpers.ts";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const fn of cleanups.splice(0)) await fn(); });

async function setup(packageOverrides: Parameters<typeof typingsPackage>[0] = {}, generatorMode: Parameters<typeof fakeGenerator>[1] = "good", libraryLicense = "MIT") {
  const dir = tempDir();
  cleanups.push(dir.cleanup);
  const main = typingsPackage(packageOverrides);
  const server = await registryFor([main], join(dir.path, "registry"));
  cleanups.push(() => server.close());
  const library = fixtureLibrary({ main, license: libraryLicense }, join(dir.path, "library"));
  const options: BuildOptions = { repoRoot: dir.path, outDir: join(dir.path, "out"), generator: fakeGenerator(dir.path, generatorMode), fetch: { registry: server.url } };
  return { dir, main, library, options, server };
}

async function check(run: () => Promise<unknown> | unknown): Promise<CheckFailure> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(CheckFailure);
    return error as CheckFailure;
  }
  throw new Error("expected a failed check");
}

describe("one build from the recorded inputs", () => {
  test("makes the package from the extracted typings, the generator's output and the generated texts", async () => {
    const { dir, library, options } = await setup();
    const produced = await produceArchive(library, options, join(dir.path, "work"));
    expect([...produced.files.keys()].sort()).toEqual(["CHANGELOG.md", "LICENSE", "README.md", "lib/index.dart", "pubspec.yaml"]);
    expect(Buffer.from(produced.files.get("LICENSE")!).toString()).toBe(MIT_TEXT);
    expect(Buffer.from(produced.files.get("README.md")!).toString()).toContain("development build"); // a fake generator is a dev one
    expect(produced.entryLibraries).toEqual(["index.dart"]);
  });

  test("the generator sees only the extracted typings: the tarball's JavaScript and bundled node_modules are not staged", async () => {
    const { dir, library, options } = await setup();
    await produceArchive(library, options, join(dir.path, "work"));
    const { listFiles } = await import("../../src/generator.ts");
    expect(listFiles(join(dir.path, "work", "stage"))).toEqual(["node_modules/fixture-lib/LICENSE", "node_modules/fixture-lib/index.d.ts", "node_modules/fixture-lib/package.json"]);
  });

  test("an integrity hash that does not match the tarball fails the build before anything is generated (integrity)", async () => {
    const { dir, library, options } = await setup();
    const wrong = { ...library, integrity: sha512Integrity(Buffer.from("not this package")) };
    const error = await check(() => produceArchive(wrong, options, join(dir.path, "work")));
    expect(error.check).toBe("integrity");
    await expect(import("node:fs").then((fs) => fs.existsSync(join(dir.path, "work", "generated")))).resolves.toBe(false);
  });

  test("a GPL-3.0 package fails the build (license), whether or not the config admits it", async () => {
    // The config parser itself refuses GPL-3.0, so the library is made with MIT and then changed to GPL-3.0.
    const { dir, library, options } = await setup({ license: "GPL-3.0", licenseText: GPL_TEXT });
    const lying = await check(() => produceArchive(library, options, join(dir.path, "work-1")));
    expect(lying.check).toBe("license");
    expect(lying.message).toMatch(/package\.json says "GPL-3\.0", the config says "MIT"/);
    const honest = await check(() => produceArchive({ ...library, license: "GPL-3.0" }, options, join(dir.path, "work-2")));
    expect(honest.check).toBe("license");
    expect(honest.message).toMatch(/not one of MIT, ISC, Apache-2.0/);
  });

  test("a package whose metadata says another licence than the config fails the build (license)", async () => {
    const { dir, library, options } = await setup({ packageLicense: "ISC" });
    expect((await check(() => produceArchive(library, options, join(dir.path, "work")))).check).toBe("license");
  });

  test("a package with no LICENSE file fails the build (license)", async () => {
    const { dir, library, options } = await setup({ licenseText: null });
    const error = await check(() => produceArchive(library, options, join(dir.path, "work")));
    expect(error.check).toBe("license");
    expect(error.message).toMatch(/no LICENSE file/);
  });

  test("a bundled dependency with a licence that is not allowed fails the build (license)", async () => {
    const dir = tempDir();
    cleanups.push(dir.cleanup);
    const main = typingsPackage();
    const linked = fixturePackage("@types/dep", "2.0.0", { "package.json": JSON.stringify({ license: "GPL-3.0" }), "index.d.ts": "export {};\n", LICENSE: GPL_TEXT }, "dep");
    const server = await registryFor([main, linked], join(dir.path, "registry"));
    cleanups.push(() => server.close());
    const library = fixtureLibrary({ main, linked: [{ pkg: linked, license: "MIT" }] }, join(dir.path, "library"));
    const error = await check(() => produceArchive(library, { repoRoot: dir.path, outDir: join(dir.path, "out"), generator: fakeGenerator(dir.path), fetch: { registry: server.url } }, join(dir.path, "work")));
    expect(error.check).toBe("license");
    expect(error.message).toMatch(/@types\/dep@2\.0\.0/);
  });

  test("a bundled dependency's licence text travels in the one LICENSE file", async () => {
    const dir = tempDir();
    cleanups.push(dir.cleanup);
    const main = typingsPackage();
    const linked = fixturePackage("@types/dep", "2.0.0", { "package.json": JSON.stringify({ license: "MIT" }), "index.d.ts": "export {};\n", LICENSE: MIT_TEXT.replace("Example", "Dep Author") }, "dep");
    const server = await registryFor([main, linked], join(dir.path, "registry"));
    cleanups.push(() => server.close());
    const library = fixtureLibrary({ main, linked: [{ pkg: linked, license: "MIT" }] }, join(dir.path, "library"));
    const produced = await produceArchive(library, { repoRoot: dir.path, outDir: join(dir.path, "out"), generator: fakeGenerator(dir.path), fetch: { registry: server.url } }, join(dir.path, "work"));
    const license = Buffer.from(produced.files.get("LICENSE")!).toString();
    expect(license).toContain("fixture-lib 1.2.3 (MIT)");
    expect(license).toContain("@types/dep 2.0.0 (MIT)");
    expect(license).toContain("Dep Author");
  });

  test("an entry the tarball does not have fails the build (extraction)", async () => {
    const { dir, library, options } = await setup();
    const error = await check(() => produceArchive({ ...library, entries: ["dist/missing.d.ts"] }, options, join(dir.path, "work")));
    expect(error.check).toBe("extraction");
  });

  test("a generator that exits with an error fails the build with its output", async () => {
    const { dir, library, options } = await setup({}, "fails");
    await expect(produceArchive(library, options, join(dir.path, "work"))).rejects.toThrow(/TS2304: Cannot find name/);
  });

  test("a generator that writes something that is not Dart fails the build (extraction)", async () => {
    const { dir, library, options } = await setup({}, "writes-json");
    const error = await check(() => produceArchive(library, options, join(dir.path, "work")));
    expect(error.message).toMatch(/files that are not Dart: report\.json/);
  });

  test("a build refuses to run below a directory that has a node_modules, which the generator's type lookup would read", () => {
    const base = mkdtempSync(join(realpathSync(tmpdir()), "bindings-anc-"));
    cleanups.push(() => rmSync(base, { recursive: true, force: true }));
    mkdirSync(join(base, "node_modules"));
    mkdirSync(join(base, "a", "b"), { recursive: true });
    try {
      assertNoAncestorNodeModules(join(base, "a", "b", "stage"));
      throw new Error("not refused");
    } catch (error) {
      expect((error as CheckFailure).check).toBe("extraction");
      expect((error as CheckFailure).message).toMatch(/exists above the build directory/);
    }
  });
});

describe("the reproducibility check (BND1-3)", () => {
  test("two builds from the same inputs, in two different directories, give the same archive", async () => {
    const { dir, library, options } = await setup();
    const { first, second } = await buildTwice(library, options, join(dir.path, "work"));
    expect(first.archive.sha256).toBe(second.archive.sha256);
    expect(first.archive.tarSha256).toBe(second.archive.tarSha256);
  });

  test.each([
    ["the clock", "clock"],
    ["a random number", "random"],
    ["the directory it was built in", "reads-cwd"],
  ] as const)("fails the build when the generator's output depends on %s", async (_label, mode) => {
    const { dir, library, options } = await setup({}, mode);
    // The clock only differs when the two builds are not in the same millisecond.
    const error = await check(async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        await buildTwice(library, options, join(dir.path, `work-${attempt}`));
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    });
    expect(error.check).toBe("reproducible");
    expect(error.message).toMatch(/two builds from the same inputs gave different archives/);
    expect(error.message).toMatch(/first: {2}sha256 [0-9a-f]{64}/);
    expect(error.message).toMatch(/second: sha256 [0-9a-f]{64}/);
  });

  test("checkReproducible compares the bytes: archives that differ by one byte fail, equal ones pass", () => {
    const files = new Map<string, Uint8Array>([["lib/a.dart", Buffer.from("a")], ["pubspec.yaml", Buffer.from("p")]]);
    const a = createArchive(files);
    expect(() => checkReproducible(a, createArchive(files))).not.toThrow();
    files.set("lib/a.dart", Buffer.from("b"));
    expect(() => checkReproducible(a, createArchive(files))).toThrow(/different archives/);
  });
});
