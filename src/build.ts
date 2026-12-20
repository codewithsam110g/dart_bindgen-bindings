import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, parse } from "node:path";
import { checkArchiveContents, createArchive, type Archive } from "./archive.ts";
import type { Library, PackageRef } from "./config.ts";
import { RUNTIME_FILES } from "./config.ts";
import { CHECK_DART_SDK, CHECK_WEB_VERSION } from "./constants.ts";
import { checkAnalyze, checkDart2js, checkDart2wasm, dartVersion, prepareWorkspace } from "./dart.ts";
import { CheckFailure } from "./errors.ts";
import {
  entryLibraryPaths,
  generatorCommandLine,
  listFiles,
  runGenerator,
  type Generator,
} from "./generator.ts";
import { assembleLicense, checkLicense, findLicenseFile, findNoticeFile, type LicenseComponent } from "./license.ts";
import { archiveFileName, recordFileName } from "./naming.ts";
import { fetchTarball, type FetchOptions } from "./npm.ts";
import { pubspecFor, renderChangelog, renderPubspec, renderReadme, type Pubspec } from "./package.ts";
import { checkRuntime, findChrome, type RuntimeScript } from "./runtime.ts";
import { extractDir, extractFiles, extractTypings, readTarGz } from "./tarball.ts";

export interface BuildOptions {
  /** The repository root: where `node_modules/dart_bindgen_*` (published generators) are. */
  repoRoot: string;
  /** Where the archive and its record are written. */
  outDir: string;
  generator: Generator;
  fetch?: FetchOptions;
  /** Progress lines. */
  log?: (line: string) => void;
  /** Keep the temporary working directory, to look at what was built. */
  keepWork?: boolean;
  /** Where Dart tools find their pub cache and so on; default is this process's environment. */
  env?: NodeJS.ProcessEnv;
}

/** What a build leaves next to its archive: enough to list the archive in the package repository (BND1-4). */
export interface BuildRecord {
  schema: 1;
  name: string;
  version: string;
  npm: PackageRef;
  linked: PackageRef[];
  archive: { file: string; sha256: string; size: number; tarSha256: string };
  /** The SHA-256 of the archive from each of the two builds; the check requires them to be equal. */
  builds: [string, string];
  generator: { mode: "published" | "dev"; version: string; reportedVersion: string; tarballIntegrity?: string };
  /** False for anything a release must refuse (D-52): a local generator, or a toolchain other than the pinned one. */
  publishable: boolean;
  notPublishableBecause: string[];
  checks: Record<string, "passed">;
  toolchain: { node: string; dart: string; web: string };
  pubspec: Pubspec;
}

export interface Produced {
  files: Map<string, Uint8Array>;
  archive: Archive;
  entryLibraries: string[];
  generatorLog: string;
}

/** TypeScript looks for `node_modules/@types` in every parent of its working directory; none may exist above the stage. */
export function assertNoAncestorNodeModules(stage: string): void {
  let dir = dirname(stage);
  for (;;) {
    if (existsSync(join(dir, "node_modules"))) {
      throw new CheckFailure("extraction", `${join(dir, "node_modules")} exists above the build directory, so the generator could read typings that are not recorded. Set TMPDIR to a directory outside any project.`);
    }
    const parent = dirname(dir);
    if (parent === dir || dir === parse(dir).root) return;
    dir = parent;
  }
}

/** The recorded typings of one library: the main package and each linked one, fetched and verified. */
async function fetchTypings(library: Library, options: BuildOptions): Promise<{ ref: PackageRef; license: string; files: Map<string, Uint8Array> }[]> {
  const subjects = [{ ref: library as PackageRef, license: library.license }, ...library.linked.map((item) => ({ ref: item as PackageRef, license: item.license }))];
  return Promise.all(
    subjects.map(async ({ ref, license }) => {
      const tarball = await fetchTarball(ref, options.fetch);
      return { ref, license, files: await extractTypings(tarball) };
    }),
  );
}

/**
 * One complete build from the recorded inputs, in its own directory: fetch and verify, extract only what
 * generation needs, check the licences, run the generator, write the package's files and make the archive.
 */
export async function produceArchive(library: Library, options: BuildOptions, directory: string): Promise<Produced> {
  const typings = await fetchTypings(library, options);

  const subjects = typings.map(({ ref, license, files }) => {
    const packageJson = files.get("package.json");
    return {
      label: `${ref.npm}@${ref.version}`,
      declared: license,
      packageJson: packageJson ? (JSON.parse(new TextDecoder().decode(packageJson)) as unknown) : undefined,
      licenseText: findLicenseFile(files)?.text,
    };
  });
  checkLicense(subjects);

  const main = typings[0]!;
  for (const entry of library.entries) {
    if (!main.files.has(entry)) throw new CheckFailure("extraction", `${library.npm}@${library.version} has no ${entry}`);
  }

  const stage = join(directory, "stage");
  assertNoAncestorNodeModules(stage);
  for (const { ref, files } of typings) {
    for (const [path, data] of files) {
      const target = join(stage, "node_modules", ...ref.npm.split("/"), ...path.split("/"));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, data);
    }
  }

  const inputs = library.entries.map((entry) => `node_modules/${library.npm}/${entry}`);
  const outDir = join(directory, "generated");
  const flags = {
    ...(library.generator.jsRoot ? { jsRoot: library.generator.jsRoot } : {}),
    ...(library.generator.rootIsDefault ? { rootIsDefault: true } : {}),
  };
  const generatorLog = await runGenerator(options.generator, { cwd: stage, inputs, outDir, ...flags });

  const generated = listFiles(outDir);
  const odd = generated.filter((path) => !path.endsWith(".dart"));
  if (odd.length > 0) throw new CheckFailure("extraction", `the generator wrote files that are not Dart: ${odd.join(", ")}`);
  const entryLibraries = entryLibraryPaths(library.entries);
  const missing = entryLibraries.filter((path) => !generated.includes(path));
  if (missing.length > 0) throw new CheckFailure("extraction", `the generator did not write ${missing.join(", ")}; it wrote ${generated.join(", ")}`);

  const files = new Map<string, Uint8Array>();
  for (const path of generated) files.set(`lib/${path}`, readFileSync(join(outDir, path)));

  const components: LicenseComponent[] = typings.map(({ ref, license, files: packageFiles }) => {
    const notice = license === "Apache-2.0" ? findNoticeFile(packageFiles) : undefined;
    return { npm: ref.npm, version: ref.version, license, text: findLicenseFile(packageFiles)!.text, ...(notice !== undefined ? { notice } : {}) };
  });
  const enc = new TextEncoder();
  files.set("LICENSE", enc.encode(assembleLicense(components)));
  files.set("pubspec.yaml", enc.encode(renderPubspec(pubspecFor(library))));
  files.set("CHANGELOG.md", enc.encode(renderChangelog(library)));
  files.set(
    "README.md",
    enc.encode(renderReadme(library, { dev: options.generator.mode === "dev", entryLibraries, generatorCommand: generatorCommandLine({ inputs, ...flags }) })),
  );

  return { files, archive: createArchive(files), entryLibraries, generatorLog };
}

/**
 * BND1-3: two builds from the same inputs, each in a directory of its own, give the same archive. Takes the
 * archives so a test can hand it two that differ.
 */
export function checkReproducible(first: Archive, second: Archive): void {
  if (Buffer.compare(first.gz, second.gz) !== 0) {
    throw new CheckFailure("reproducible", [
      "two builds from the same inputs gave different archives",
      `first:  sha256 ${first.sha256} (tar ${first.tarSha256})`,
      `second: sha256 ${second.sha256} (tar ${second.tarSha256})`,
    ]);
  }
}

/**
 * BND1-3: builds the library twice, each time from the recorded inputs in a directory of its own, and requires
 * the same archive. The two directories differ in depth and name length, so a path that leaks into the output
 * shows up as a difference.
 */
export async function buildTwice(library: Library, options: BuildOptions, base: string): Promise<{ first: Produced; second: Produced }> {
  const first = await produceArchive(library, options, join(base, "build-1"));
  const second = await produceArchive(library, options, join(base, "build-two-in-a-longer-directory-name", "nested"));
  checkReproducible(first.archive, second.archive);
  return { first, second };
}

/** The runtime test's files for a library: the real library's browser builds, and the committed program and answers. */
async function loadRuntimeTest(library: Library, options: BuildOptions) {
  const scripts: RuntimeScript[] = [];
  for (const script of library.runtime.scripts) {
    const tarball = await fetchTarball(script, options.fetch);
    const load = script.load ?? "classic";
    if (load === "amd") {
      // The AMD loader fetches the modules from the page's server, so the whole directory is taken (BND3-3).
      const files = await extractDir(tarball, script.dir!);
      scripts.push({ name: `${script.npm} ${script.dir}`, load, npm: script.npm, files, loader: script.file, dir: script.dir, modules: script.modules });
    } else {
      const found = await extractFiles(tarball, [script.file]);
      scripts.push({
        name: `${script.npm} ${script.file}`,
        load,
        data: found.get(script.file)!,
        ...(load === "module" ? { npm: script.npm, servePath: `${script.npm}/${script.file}`, global: script.global } : {}),
      });
    }
  }
  const read = (file: string): string => readFileSync(join(library.dir, "runtime", file), "utf8");
  return { program: read(RUNTIME_FILES.program), oracle: read(RUNTIME_FILES.oracle), expected: read(RUNTIME_FILES.expected), scripts };
}

export interface BuildResult {
  archivePath: string;
  recordPath: string;
  record: BuildRecord;
}

/**
 * The whole pipeline for one library. Nothing is written to `outDir` unless every check passes: the archive and
 * its record appear together, or not at all.
 */
export async function buildLibrary(library: Library, options: BuildOptions): Promise<BuildResult> {
  const log = options.log ?? (() => undefined);
  const base = mkdtempSync(join(realpathSync(tmpdir()), "bindings-build-"));
  try {
    const dart = await dartVersion(options.env);
    const chrome = findChrome(options.env ?? process.env);
    if (!chrome) throw new CheckFailure("runtime", "no Chrome found: install Chrome or Chromium, or set CHROME_BIN");

    log(`${library.name}: two builds from scratch`);
    const { first, second } = await buildTwice(library, options, base);
    log(`${library.name}: both builds are ${first.archive.sha256}`);

    log(`${library.name}: archive contents`);
    await checkArchiveContents(first.archive.gz);
    const files = new Map<string, Uint8Array>();
    for (const [path, file] of await readTarGz(first.archive.gz, { check: "archive-contents" })) files.set(path, file.data);

    log(`${library.name}: dart pub get, dart analyze`);
    const workspace = await prepareWorkspace(files, library.name, join(base, "check"), options.env);
    await checkAnalyze(workspace);
    log(`${library.name}: dart2js`);
    await checkDart2js(workspace);
    log(`${library.name}: dart2wasm`);
    await checkDart2wasm(workspace);
    log(`${library.name}: runtime test in headless Chrome`);
    await checkRuntime(workspace, await loadRuntimeTest(library, options));

    const notPublishableBecause: string[] = [];
    if (options.generator.mode === "dev") notPublishableBecause.push("built with a local generator (D-52)");
    if (dart !== CHECK_DART_SDK) notPublishableBecause.push(`Dart ${dart} is not the pinned ${CHECK_DART_SDK}`);

    const file = archiveFileName(library.name, library.packageVersion);
    const record: BuildRecord = {
      schema: 1,
      name: library.name,
      version: library.packageVersion,
      npm: { npm: library.npm, version: library.version, integrity: library.integrity },
      linked: library.linked.map(({ npm, version, integrity }) => ({ npm, version, integrity })),
      archive: { file, sha256: first.archive.sha256, size: first.archive.gz.length, tarSha256: first.archive.tarSha256 },
      builds: [first.archive.sha256, second.archive.sha256],
      generator: {
        mode: options.generator.mode,
        version: library.generator.version,
        reportedVersion: options.generator.reportedVersion,
        ...(options.generator.tarballIntegrity ? { tarballIntegrity: options.generator.tarballIntegrity } : {}),
      },
      publishable: notPublishableBecause.length === 0,
      notPublishableBecause,
      checks: {
        integrity: "passed",
        license: "passed",
        "archive-contents": "passed",
        reproducible: "passed",
        "dart-analyze": "passed",
        dart2js: "passed",
        dart2wasm: "passed",
        runtime: "passed",
      },
      toolchain: { node: process.version, dart, web: CHECK_WEB_VERSION },
      pubspec: pubspecFor(library),
    };

    mkdirSync(options.outDir, { recursive: true });
    const archivePath = join(options.outDir, file);
    const recordPath = join(options.outDir, recordFileName(library.name, library.packageVersion));
    writeFileSync(archivePath, first.archive.gz);
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`);
    return { archivePath, recordPath, record };
  } finally {
    if (!options.keepWork) rmSync(base, { recursive: true, force: true });
    else log(`kept working directory ${base}`);
  }
}

