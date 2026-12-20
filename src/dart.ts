import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { CheckFailure, type CheckName } from "./errors.ts";
import { CHECK_WEB_VERSION } from "./constants.ts";

const exec = promisify(execFile);

export interface Tool {
  code: number;
  output: string;
}

/** Runs a program and returns its exit code and output instead of throwing, so each check words its own failure. */
export async function run(command: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv; timeoutMs?: number }): Promise<Tool> {
  try {
    const { stdout, stderr } = await exec(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      maxBuffer: 256 * 1024 * 1024,
      timeout: options.timeoutMs ?? 20 * 60 * 1000,
    });
    return { code: 0, output: `${stdout}${stderr}` };
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; code?: number | string; killed?: boolean; message: string };
    const output = `${failure.stdout ?? ""}${failure.stderr ?? ""}`;
    if (typeof failure.code === "string") throw new Error(`could not run ${command}: ${failure.message}`);
    return { code: failure.code ?? 1, output: failure.killed ? `${output}\n(timed out)` : output };
  }
}

export function tail(output: string, lines = 40): string {
  return output.trim().split("\n").slice(-lines).join("\n");
}

/** The Dart SDK's version, for the build record and to refuse a different one. */
export async function dartVersion(env?: NodeJS.ProcessEnv): Promise<string> {
  const result = await run("dart", ["--version"], { cwd: process.cwd(), ...(env ? { env } : {}) });
  const match = /Dart SDK version: (\d+\.\d+\.\d+)/.exec(result.output);
  if (!match) throw new Error(`could not read the Dart SDK version from: ${result.output}`);
  return match[1]!;
}

/** A Dart package on disk, written from the files that are in the archive, and the harness that uses it. */
export interface Workspace {
  /** The package as a user gets it. */
  packageDir: string;
  /** A second package that depends on the first by path; the compile and runtime programs live here. */
  harnessDir: string;
  name: string;
  /** Every `lib/**\/*.dart` path of the package. */
  libraries: string[];
  env: NodeJS.ProcessEnv;
}

function failureText(result: Tool): string[] {
  return tail(result.output).split("\n");
}

/** `pubspec.yaml` of the harness: the package under test by path, and the pinned `web` the checks use. */
function harnessPubspec(name: string): string {
  return [
    `name: bindgen_check`,
    `publish_to: none`,
    `environment:`,
    `  sdk: ">=3.4.0 <4.0.0"`,
    `dependencies:`,
    `  ${name}:`,
    `    path: ../package`,
    `dependency_overrides:`,
    `  web: ${CHECK_WEB_VERSION}`,
    ``,
  ].join("\n");
}

/**
 * Lays an archive's files out as a package and a harness, and runs `dart pub get` in both. The package is
 * written from the archive, so what is analysed and compiled is what a user would get. `pubspec_overrides.yaml`
 * pins `web` for the check only; it is not one of the archive's files.
 */
export async function prepareWorkspace(files: ReadonlyMap<string, Uint8Array>, name: string, directory: string, env?: NodeJS.ProcessEnv): Promise<Workspace> {
  const packageDir = join(directory, "package");
  const harnessDir = join(directory, "harness");
  for (const [path, data] of files) {
    const target = join(packageDir, ...path.split("/"));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
  }
  writeFileSync(join(packageDir, "pubspec_overrides.yaml"), `dependency_overrides:\n  web: ${CHECK_WEB_VERSION}\n`);
  mkdirSync(harnessDir, { recursive: true });
  writeFileSync(join(harnessDir, "pubspec.yaml"), harnessPubspec(name));
  const workspace: Workspace = {
    packageDir,
    harnessDir,
    name,
    libraries: [...files.keys()].filter((path) => path.startsWith("lib/") && path.endsWith(".dart")).sort(),
    env: env ?? process.env,
  };
  for (const cwd of [packageDir, harnessDir]) {
    const result = await run("dart", ["pub", "get"], { cwd, env: workspace.env });
    if (result.code !== 0) throw new CheckFailure("dart-analyze", [`dart pub get failed in ${cwd === packageDir ? "the package" : "the harness"}:`, ...failureText(result)]);
  }
  return workspace;
}

/**
 * BND1-3: `dart analyze` finds nothing, not even an info. The package is analysed with the analyzer's default
 * options (no `analysis_options.yaml` is in the archive, so a user's analyzer sees the same rules).
 */
export async function checkAnalyze(workspace: Workspace): Promise<string> {
  const result = await run("dart", ["analyze", "--fatal-infos", "--fatal-warnings", "."], { cwd: workspace.packageDir, env: workspace.env });
  if (result.code !== 0) throw new CheckFailure("dart-analyze", [`dart analyze exited with ${result.code}:`, ...failureText(result)]);
  return result.output.trim();
}

/** A program that imports every library of the package, each under its own prefix. */
export function allLibrariesProgram(workspace: Workspace): string {
  const imports = workspace.libraries.map(
    (path, index) => `import 'package:${workspace.name}/${path.slice("lib/".length)}' as l${index};`,
  );
  return ["// ignore_for_file: unused_import", ...imports, "", "void main() {}", ""].join("\n");
}

async function compileEverything(workspace: Workspace, check: Extract<CheckName, "dart2js" | "dart2wasm">): Promise<string> {
  writeFileSync(join(workspace.harnessDir, "all.dart"), allLibrariesProgram(workspace));
  const args = check === "dart2js" ? ["compile", "js", "-o", "all.js", "all.dart"] : ["compile", "wasm", "-o", "all.wasm", "all.dart"];
  const result = await run("dart", args, { cwd: workspace.harnessDir, env: workspace.env });
  if (result.code !== 0) throw new CheckFailure(check, [`dart ${args.slice(0, 2).join(" ")} exited with ${result.code}:`, ...failureText(result)]);
  return result.output.trim();
}

/** BND1-3: dart2js compiles a program that imports every library. It applies the static rules `dart analyze` leaves out. */
export function checkDart2js(workspace: Workspace): Promise<string> {
  return compileEverything(workspace, "dart2js");
}

/** BND1-3: dart2wasm compiles the same program. */
export function checkDart2wasm(workspace: Workspace): Promise<string> {
  return compileEverything(workspace, "dart2wasm");
}

