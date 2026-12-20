import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { buildLibrary, type BuildOptions } from "../../src/build.ts";
import { CheckFailure, type CheckName } from "../../src/errors.ts";
import { sha512Integrity } from "../../src/npm.ts";
import { fakeGenerator, fixtureLibrary, registryFor, tempDir, typingsPackage } from "../helpers.ts";
import { GOOD_LIBRARY, toolchainEnv } from "./support.ts";

/**
 * Every check, wired into the real build: a deliberately broken input goes through `buildLibrary` and the build
 * fails with that check's name, and leaves no archive and no record behind. The generator here is a stand-in that
 * writes the Dart the test gives it; everything after it is the real pipeline.
 */
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const fn of cleanups.splice(0)) await fn(); });

const PROGRAM = "import 'package:bindgen_fixture_lib/index.dart';\nvoid main() {\n  print(Fixture().size);\n}\n";
const ORACLE = "emit(new Fixture().size);\n";

async function attempt(options: { dart?: string; mode?: Parameters<typeof fakeGenerator>[1]; expected?: string; package?: Parameters<typeof typingsPackage>[0]; integrity?: string; sdkLibrary?: string } = {}) {
  const dir = tempDir();
  cleanups.push(dir.cleanup);
  const main = typingsPackage(options.package);
  const server = await registryFor([main], join(dir.path, "registry"));
  cleanups.push(() => server.close());
  const library = fixtureLibrary({ main }, join(dir.path, "library"));
  mkdirSync(join(library.dir, "runtime"), { recursive: true });
  writeFileSync(join(library.dir, "runtime", "main.dart"), PROGRAM);
  writeFileSync(join(library.dir, "runtime", "oracle.js"), ORACLE);
  writeFileSync(join(library.dir, "runtime", "expected.txt"), options.expected ?? "3\n");
  const out = join(dir.path, "out");
  const buildOptions: BuildOptions = {
    repoRoot: dir.path,
    outDir: out,
    generator: fakeGenerator(dir.path, options.mode ?? "good", options.dart ?? GOOD_LIBRARY),
    fetch: { registry: server.url },
    env: toolchainEnv(),
  };
  const target = options.integrity ? { ...library, integrity: options.integrity } : library;
  try {
    const result = await buildLibrary(target, buildOptions);
    return { passed: true as const, result, out };
  } catch (error) {
    if (!(error instanceof CheckFailure)) throw error;
    return { passed: false as const, check: error.check as CheckName, message: error.message, out };
  }
}

const left = (out: string) => (existsSync(out) ? readdirSync(out) : []);

describe("each check fails the whole build, and nothing is written (BND1-3)", () => {
  test("control: a good package passes every check, and the archive and record are written", async () => {
    const run = await attempt();
    expect(run.passed).toBe(true);
    if (run.passed) {
      expect(left(run.out).sort()).toEqual(["bindgen_fixture_lib-1.2.0.build.json", "bindgen_fixture_lib-1.2.0.tar.gz"]);
      expect(Object.values(run.result.record.checks)).toEqual(Array(8).fill("passed"));
      expect(run.result.record.builds[0]).toBe(run.result.record.builds[1]);
    }
  });

  test.each([
    ["integrity: the tarball is not the recorded one", { integrity: sha512Integrity(Buffer.from("other")) }, "integrity"],
    ["license: the typings are GPL-3.0", { package: { license: "GPL-3.0", licenseText: "GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\n" } }, "license"],
    ["license: the metadata names another licence", { package: { packageLicense: "ISC" } }, "license"],
    ["license: no LICENSE file", { package: { licenseText: null } }, "license"],
    ["reproducible: the generator writes the time", { mode: "clock" as const }, "reproducible"],
    ["reproducible: the generator writes a random number", { mode: "random" as const }, "reproducible"],
    ["reproducible: the generator writes the directory it ran in", { mode: "reads-cwd" as const }, "reproducible"],
    ["archive-contents: a library with a name the archive does not allow", { mode: "odd-name" as const }, "archive-contents"],
    ["dart-analyze: a warning", { dart: `import 'dart:math';\n${GOOD_LIBRARY}` }, "dart-analyze"],
    ["dart-analyze: an error", { dart: `${GOOD_LIBRARY}\nint broken = 'x';\n` }, "dart-analyze"],
    ["dart2js: an integer JavaScript cannot hold", { dart: `${GOOD_LIBRARY}\nconst big = 9007199254740993;\nint useBig() => big;\n` }, "dart2js"],
    ["dart2wasm: dart:html", { dart: `// ignore_for_file: deprecated_member_use\nimport 'dart:html';\n${GOOD_LIBRARY}\nvoid use() { window.alert('x'); }\n` }, "dart2wasm"],
    ["runtime: the program's answers are not the committed ones", { expected: "4\n" }, "runtime"],
  ] as const)("%s", async (_label, options, check) => {
    const run = await attempt(options as Parameters<typeof attempt>[0]);
    expect(run.passed).toBe(false);
    if (!run.passed) {
      expect(run.check).toBe(check);
      expect(left(run.out)).toEqual([]);
    }
  });

  test("a licence on the list is not enough on its own: the text must read as that licence", async () => {
    const run = await attempt({ package: { licenseText: "Some other terms entirely.\n" } });
    expect(run.passed).toBe(false);
    if (!run.passed) expect(run.message).toMatch(/does not read as MIT/);

  });
});
