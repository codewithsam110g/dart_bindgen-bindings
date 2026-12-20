import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, posix, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { sha512Integrity } from "./npm.ts";

const exec = promisify(execFile);

/** A `dart_bindgen` ready to run. */
export interface Generator {
  /** `published`: the version in this repository's lockfile. `dev`: a local build, never releasable (D-52). */
  mode: "published" | "dev";
  /** The `dist/cli.js` to run with Node. */
  cli: string;
  /** The version the package itself reports in its `package.json`. */
  reportedVersion: string;
  /** For `dev`: the integrity of the tarball it was installed from. */
  tarballIntegrity?: string;
}

/** `2.0.0` becomes the dependency alias `dart_bindgen_2_0_0`, as the generator's own repository names its pins. */
export function generatorAlias(version: string): string {
  return `dart_bindgen_${version.replaceAll(".", "_")}`;
}

function readPackage(dir: string): { name?: string; version?: string; bin?: unknown } {
  return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string; version?: string; bin?: unknown };
}

/**
 * A published generator is the version this repository's lockfile pins, installed by `pnpm install
 * --frozen-lockfile` under an alias (`"dart_bindgen_2_0_0": "npm:dart_bindgen@2.0.0"`). The lockfile fixes
 * the generator and every package it depends on, which a bare `npm install dart_bindgen@2.0.0` would not: its
 * dependencies are ranges.
 */
export function publishedGenerator(repoRoot: string, version: string): Generator {
  const alias = generatorAlias(version);
  const dir = join(repoRoot, "node_modules", alias);
  if (!existsSync(join(dir, "package.json"))) {
    throw new Error(
      `dart_bindgen ${version} is not installed. Add "${alias}": "npm:dart_bindgen@${version}" to package.json and run pnpm install, or build against a local generator with --dev-generator <tarball>.`,
    );
  }
  const pkg = readPackage(dir);
  if (pkg.name !== "dart_bindgen" || pkg.version !== version) {
    throw new Error(`node_modules/${alias} is ${pkg.name}@${pkg.version}, not dart_bindgen@${version}`);
  }
  return { mode: "published", cli: join(dir, "dist", "cli.js"), reportedVersion: pkg.version };
}

/**
 * A local build: the tarball `npm pack` makes of the generator's own repository, installed into a directory
 * named by the tarball's hash. Its dependencies are whatever npm resolves today, so what it makes is a test of
 * the pipeline, and the result is marked not publishable.
 */
export async function devGenerator(tarball: string, cacheDir: string): Promise<Generator> {
  const bytes = readFileSync(tarball);
  const integrity = sha512Integrity(bytes);
  const key = createHash("sha256").update(integrity).digest("hex").slice(0, 16);
  const prefix = join(cacheDir, "dev-generator", key);
  const dir = join(prefix, "node_modules", "dart_bindgen");
  if (!existsSync(join(dir, "dist", "cli.js"))) {
    mkdirSync(prefix, { recursive: true });
    await exec(
      "npm",
      ["install", "--prefix", prefix, "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", resolve(tarball)],
      { maxBuffer: 64 * 1024 * 1024 },
    );
  }
  const pkg = readPackage(dir);
  return { mode: "dev", cli: join(dir, "dist", "cli.js"), reportedVersion: pkg.version ?? "unknown", tarballIntegrity: integrity };
}

/** The environment the generator runs in: nothing of the machine's but where to find programs. */
export function generatorEnvironment(): NodeJS.ProcessEnv {
  return { PATH: process.env.PATH ?? "", LC_ALL: "C", TZ: "UTC" };
}

export interface GeneratorRun {
  /** The directory the inputs are relative to: it holds `node_modules/` with the typings. */
  cwd: string;
  /** `node_modules/<package>/<entry>` for each entry. */
  inputs: string[];
  outDir: string;
  jsRoot?: string;
  /** The root's value is the module's default export itself (`--root-is-default`, D-58). */
  rootIsDefault?: boolean;
}

/** The arguments of the one command that makes a library's Dart. */
export function generatorArguments(run: Pick<GeneratorRun, "inputs" | "jsRoot" | "rootIsDefault">, outDir: string): string[] {
  return [
    ...run.inputs.flatMap((input) => ["-d", input]),
    "-o",
    outDir,
    "--target",
    "js_interop", // D-47: packages carry dart:js_interop output
    ...(run.jsRoot ? ["--js-root", run.jsRoot] : []),
    ...(run.rootIsDefault ? ["--root-is-default"] : []),
  ];
}

/** The same command as a line a person can run, for the package's README. */
export function generatorCommandLine(run: Pick<GeneratorRun, "inputs" | "jsRoot" | "rootIsDefault">): string {
  return ["dart_bindgen", ...generatorArguments(run, "lib")].join(" ");
}

/** Runs the generator's CLI. Returns what it printed; a non-zero exit is an error with the end of its output. */
export async function runGenerator(generator: Generator, run: GeneratorRun): Promise<string> {
  mkdirSync(run.outDir, { recursive: true });
  try {
    const { stdout, stderr } = await exec(process.execPath, [generator.cli, ...generatorArguments(run, run.outDir)], {
      cwd: run.cwd,
      env: generatorEnvironment(),
      maxBuffer: 256 * 1024 * 1024,
      timeout: 15 * 60 * 1000,
    });
    return `${stdout}${stderr}`;
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; code?: number };
    const tail = `${failure.stdout ?? ""}${failure.stderr ?? ""}`.trim().split("\n").slice(-25).join("\n");
    throw new Error(`dart_bindgen exited with ${failure.code}:\n${tail}`);
  }
}

/** Every file under a directory, as `/`-separated paths relative to it, sorted. */
export function listFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const stat = statSync(path);
      if (stat.isDirectory()) walk(path);
      else found.push(relative(root, path).split(sep).join(posix.sep));
    }
  };
  walk(root);
  return found;
}

/**
 * Where the generator writes an entry's library: the entry's path relative to the directory all the entries
 * share, with `.d.ts` turned into `.dart` (README: "output paths are relative to the common directory of the
 * inputs").
 */
export function entryLibraryPaths(entries: string[]): string[] {
  const directories = entries.map((entry) => posix.dirname(entry).split("/"));
  const common: string[] = [];
  const first = directories[0] ?? [];
  for (let index = 0; index < first.length; index++) {
    const part = first[index]!;
    if (directories.every((parts) => parts[index] === part)) common.push(part);
    else break;
  }
  const base = common.join("/") || ".";
  return entries.map((entry) => posix.relative(base, entry).replace(/\.d\.(?:ts|mts|cts)$/, ".dart"));
}

