import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { CheckFailure } from "./errors.ts";
import { declaredLicenseProblems } from "./license.ts";
import { bindingsName, bindingsVersion, isExactVersion, isNpmName } from "./naming.ts";

/**
 * The config format is JSON, one file per library: `libraries/<name>/library.json`. JSON because Node reads it
 * with nothing installed, it has one way to write each value (YAML reads `no` as false and `1.10` as 1.1), and a
 * pull request that changes a pinned hash shows as a one-line diff. It has no comments, so a note that has to
 * travel with a library goes in the changelog entry. This file is the only reader: it names every field it
 * accepts, and a field it does not know is an error, so a typo such as `jsroot` cannot be silently ignored.
 */

export interface PackageRef {
  /** The npm package name. */
  npm: string;
  /** An exact version: three numbers with an optional prerelease (BND3-2), no range, no tag. */
  version: string;
  /** npm's `dist.integrity` for that version's tarball: `sha512-` and base64. */
  integrity: string;
}

export interface LinkedTyping extends PackageRef {
  /** The licence of this typings package, as SPDX identifier. Bundled typings are held to the same bar. */
  license: string;
}

export interface RuntimeScript extends PackageRef {
  /** The browser build to load, relative to the package root. For an AMD build, the loader's file. */
  file: string;
  /**
   * How the page loads it (BND3-3): a classic script inlined into the page (the default, as before), an ES
   * module imported from a file the page serves, or an AMD build loaded with the package's own loader.
   */
  load?: "classic" | "module" | "amd";
  /** module only: the global the module's namespace is merged into, e.g. `THREE` or `CM`. */
  global?: string;
  /** amd only: the directory of the package that holds the AMD tree; it is served whole. */
  dir?: string;
  /** amd only: the AMD module IDs to require after the loader, e.g. `["vs/editor/editor.main"]`. */
  modules?: string[];
}

export interface ChangelogEntry {
  version: string;
  note: string;
}

export interface LibraryConfig extends PackageRef {
  /** The licence of the typings package, as SPDX identifier. */
  license: string;
  /** The `.d.ts` files to generate from, relative to the package root. */
  entries: string[];
  /** Typings the entries import, each pinned like the main package; their bindings are bundled (D-45). */
  linked: LinkedTyping[];
  generator: {
    /** The `dart_bindgen` version. */
    version: string;
    /** `--js-root`, where the library's script build defines a global the typings do not. */
    jsRoot?: string;
    /** `--root-is-default` (D-58): the root's value is the module's default export itself, as hls.js's `window.Hls` is the Hls class. */
    rootIsDefault?: boolean;
  };
  /** Our own counter: the patch number of the package version (D-47). */
  revision: number;
  runtime: {
    /** The real library's browser builds, loaded in this order before the test runs. */
    scripts: RuntimeScript[];
  };
  /** Newest first. The first entry's version is this build's version. */
  changelog: ChangelogEntry[];
}

/** A config with everything derived from it and the place it was read from. */
export interface Library extends LibraryConfig {
  /** `bindgen_<library>` (D-47). */
  name: string;
  /** The package version: the library's major and minor, then `revision`. */
  packageVersion: string;
  /** Absolute path of `libraries/<name>/`. */
  dir: string;
}

export interface IndexEntry {
  npm: string;
  name: string;
}

export const SHA512_INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
const JS_ROOT = /^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*$/;

/** The files the runtime test is made of, by convention, in `libraries/<name>/runtime/`. */
export const RUNTIME_FILES = { program: "main.dart", oracle: "oracle.js", expected: "expected.txt" } as const;

class Problems {
  readonly list: string[] = [];
  constructor(private readonly file: string) {}
  add(path: string, message: string): void {
    this.list.push(`${this.file}: ${path}: ${message}`);
  }
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function object(value: unknown, path: string, known: string[], problems: Problems): Json | undefined {
  if (!isObject(value)) {
    problems.add(path, "must be an object");
    return undefined;
  }
  for (const key of Object.keys(value)) {
    if (!known.includes(key)) problems.add(`${path}.${key}`, `unknown field (known: ${known.join(", ")})`);
  }
  return value;
}

function string(object: Json, key: string, path: string, problems: Problems, optional = false): string | undefined {
  const value = object[key];
  if (value === undefined) {
    if (!optional) problems.add(`${path}.${key}`, "is required");
    return undefined;
  }
  if (typeof value !== "string" || value === "") {
    problems.add(`${path}.${key}`, "must be a non-empty string");
    return undefined;
  }
  return value;
}

function packageRef(object: Json, path: string, problems: Problems): PackageRef | undefined {
  const npm = string(object, "npm", path, problems);
  const version = string(object, "version", path, problems);
  const integrity = string(object, "integrity", path, problems);
  if (npm !== undefined && !isNpmName(npm)) problems.add(`${path}.npm`, `${JSON.stringify(npm)} is not a valid npm package name`);
  if (version !== undefined && !isExactVersion(version)) {
    problems.add(`${path}.version`, `${JSON.stringify(version)} is not an exact version (three numbers with an optional prerelease, no range or tag)`);
  }
  if (integrity !== undefined && !SHA512_INTEGRITY.test(integrity)) {
    problems.add(`${path}.integrity`, "must be npm's sha512 integrity string (sha512- and base64)");
  }
  if (npm === undefined || version === undefined || integrity === undefined) return undefined;
  return { npm, version, integrity };
}

function relativePath(value: string, path: string, problems: Problems, suffix: RegExp, suffixText: string): void {
  if (value.startsWith("/") || value.includes("\\") || value.split("/").some((part) => part === ".." || part === "." || part === "")) {
    problems.add(path, `${JSON.stringify(value)} must be a relative path inside the package, with no "..", "." or empty part`);
  } else if (!suffix.test(value)) {
    problems.add(path, `${JSON.stringify(value)} must end in ${suffixText}`);
  }
}

function majorMinor(version: string): string {
  return version.split(".").slice(0, 2).join(".");
}

/** Reads and validates one library config. Every problem is reported, not only the first. */
export function parseLibrary(text: string, file: string, dir: string): Library {
  const problems = new Problems(file);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new CheckFailure("config", `${file}: not valid JSON: ${(error as Error).message}`);
  }
  const top = object(raw, "$", ["npm", "version", "integrity", "license", "entries", "linked", "generator", "revision", "runtime", "changelog"], problems);
  if (!top) throw new CheckFailure("config", problems.list);

  const main = packageRef(top, "$", problems);
  const license = string(top, "license", "$", problems);
  if (license !== undefined) problems.list.push(...declaredLicenseProblems(file, license));

  const entries: string[] = [];
  if (!Array.isArray(top.entries) || top.entries.length === 0) {
    problems.add("$.entries", "must be a non-empty array of .d.ts paths");
  } else {
    top.entries.forEach((entry, index) => {
      if (typeof entry !== "string") return problems.add(`$.entries[${index}]`, "must be a string");
      relativePath(entry, `$.entries[${index}]`, problems, /\.d\.(?:ts|mts|cts)$/, ".d.ts, .d.mts or .d.cts");
      entries.push(entry);
    });
    if (new Set(entries).size !== entries.length) problems.add("$.entries", "lists a path twice");
  }

  const linked: LinkedTyping[] = [];
  if (!Array.isArray(top.linked)) {
    problems.add("$.linked", "must be an array (empty when the typings import nothing else)");
  } else {
    top.linked.forEach((item, index) => {
      const path = `$.linked[${index}]`;
      const entry = object(item, path, ["npm", "version", "integrity", "license"], problems);
      if (!entry) return;
      const ref = packageRef(entry, path, problems);
      const itsLicense = string(entry, "license", path, problems);
      if (itsLicense !== undefined) problems.list.push(...declaredLicenseProblems(`${file}: ${path}`, itsLicense));
      if (ref && itsLicense !== undefined) linked.push({ ...ref, license: itsLicense });
    });
    const names = linked.map((item) => item.npm);
    if (new Set(names).size !== names.length) problems.add("$.linked", "lists a package twice");
    if (main && names.includes(main.npm)) problems.add("$.linked", "lists the main package");
  }

  const generator = object(top.generator, "$.generator", ["version", "jsRoot", "rootIsDefault"], problems);
  let generatorConfig: LibraryConfig["generator"] | undefined;
  if (generator) {
    const version = string(generator, "version", "$.generator", problems);
    const jsRoot = string(generator, "jsRoot", "$.generator", problems, true);
    if (version !== undefined && !isExactVersion(version)) {
      problems.add("$.generator.version", `${JSON.stringify(version)} is not an exact version`);
    }
    if (jsRoot !== undefined && !JS_ROOT.test(jsRoot)) problems.add("$.generator.jsRoot", `${JSON.stringify(jsRoot)} is not a JavaScript global name`);
    const rootIsDefault = generator.rootIsDefault;
    if (rootIsDefault !== undefined && typeof rootIsDefault !== "boolean") {
      problems.add("$.generator.rootIsDefault", "must be a boolean");
    }
    if (version !== undefined) {
      generatorConfig = {
        version,
        ...(jsRoot !== undefined ? { jsRoot } : {}),
        ...(rootIsDefault === true ? { rootIsDefault: true } : {}),
      };
    }
  }

  const revision = top.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) {
    problems.add("$.revision", "must be a whole number, 0 or more");
  }

  const scripts: RuntimeScript[] = [];
  const runtime = object(top.runtime, "$.runtime", ["scripts"], problems);
  if (runtime) {
    if (!Array.isArray(runtime.scripts) || runtime.scripts.length === 0) {
      problems.add("$.runtime.scripts", "must be a non-empty array: the real library the runtime test runs against");
    } else {
      runtime.scripts.forEach((item, index) => {
        const path = `$.runtime.scripts[${index}]`;
        const script = object(item, path, ["npm", "version", "integrity", "file", "load", "global", "dir", "modules"], problems);
        if (!script) return;
        const ref = packageRef(script, path, problems);
        const scriptFile = string(script, "file", path, problems);

        const load = script.load;
        if (load !== undefined && load !== "classic" && load !== "module" && load !== "amd") {
          problems.add(`${path}.load`, `${JSON.stringify(load)} is not one of classic, module, amd`);
        }
        const kind = load === "module" || load === "amd" ? load : "classic";
        // A module build may be .mjs or .cjs; a classic script and an AMD loader are .js (BND3-3).
        if (scriptFile !== undefined) {
          if (kind === "module") relativePath(scriptFile, `${path}.file`, problems, /\.(?:js|mjs|cjs)$/, ".js, .mjs or .cjs");
          else relativePath(scriptFile, `${path}.file`, problems, /\.js$/, ".js");
        }
        // Each field belongs to one loading path (BND3-3); a field of another path is a mistake, not an option.
        let global: string | undefined;
        if (script.global !== undefined) {
          if (kind !== "module") problems.add(`${path}.global`, "is only used with load module");
          else {
            global = string(script, "global", path, problems);
            if (global !== undefined && !JS_ROOT.test(global)) problems.add(`${path}.global`, `${JSON.stringify(global)} is not a JavaScript global name`);
          }
        }
        let dir: string | undefined;
        let modules: string[] | undefined;
        if (script.dir !== undefined) {
          if (kind !== "amd") problems.add(`${path}.dir`, "is only used with load amd");
          else {
            dir = string(script, "dir", path, problems);
            if (dir !== undefined && (dir.startsWith("/") || dir.includes("\\") || dir.split("/").some((part) => part === ".." || part === "." || part === ""))) {
              problems.add(`${path}.dir`, `${JSON.stringify(dir)} must be a relative path inside the package, with no "..", "." or empty part`);
            }
            if (dir !== undefined && scriptFile !== undefined && !scriptFile.startsWith(`${dir}/`)) {
              problems.add(`${path}.file`, `${JSON.stringify(scriptFile)} is not inside the served directory ${JSON.stringify(dir)}`);
            }
          }
        }
        if (script.modules !== undefined) {
          if (kind !== "amd") problems.add(`${path}.modules`, "is only used with load amd");
          else if (!Array.isArray(script.modules)) problems.add(`${path}.modules`, "must be an array of AMD module IDs");
          else {
            modules = [];
            script.modules.forEach((module, moduleIndex) => {
              if (typeof module !== "string" || module === "") problems.add(`${path}.modules[${moduleIndex}]`, "must be a non-empty string");
              else modules!.push(module);
            });
            if (modules.length === 0) problems.add(`${path}.modules`, "must name at least one module to load");
            else {
              // The page gives the loader one require.config paths entry: the first segment of the module IDs.
              const prefix = modules[0]!.split("/")[0];
              if (modules.some((module) => module.split("/")[0] !== prefix)) {
                problems.add(`${path}.modules`, "every module ID must share one first segment, the require.config paths key");
              }
            }
          }
        }
        if (kind === "amd") {
          if (script.dir === undefined) problems.add(`${path}.dir`, "is required with load amd: the directory the modules are served from");
          if (script.modules === undefined) problems.add(`${path}.modules`, "is required with load amd: the module IDs to load");
        }

        if (ref && scriptFile !== undefined) {
          scripts.push({ ...ref, file: scriptFile, load: kind, ...(global !== undefined ? { global } : {}), ...(dir !== undefined ? { dir } : {}), ...(modules !== undefined ? { modules } : {}) });
          // The typings describe one release line; testing them against another would prove nothing. That is a
          // fact about the library's own runtime build: a typings package's dependencies have release lines of
          // their own (@codemirror/view 6.44 runs with @codemirror/state 6.7), so the check applies only to the
          // script that is the library itself: its own npm name, or the unscoped name of an @types package.
          const ownRuntime = main !== undefined && (ref.npm === main.npm || (main.npm.startsWith("@types/") && ref.npm === main.npm.slice("@types/".length)));
          if (ownRuntime && majorMinor(ref.version) !== majorMinor(main.version)) {
            problems.add(`${path}.version`, `${ref.version} is not on the same major.minor as the typings (${main.version}), so the runtime test would not test these typings`);
          }
        }
      });
    }
  }

  const changelog: ChangelogEntry[] = [];
  if (!Array.isArray(top.changelog) || top.changelog.length === 0) {
    problems.add("$.changelog", "must be a non-empty array, newest first");
  } else {
    top.changelog.forEach((item, index) => {
      const path = `$.changelog[${index}]`;
      const entry = object(item, path, ["version", "note"], problems);
      if (!entry) return;
      const version = string(entry, "version", path, problems);
      const note = string(entry, "note", path, problems);
      if (version !== undefined && !isExactVersion(version)) problems.add(`${path}.version`, `${JSON.stringify(version)} is not a version`);
      if (note !== undefined && /[\r\n]/.test(note)) problems.add(`${path}.note`, "must be one line");
      if (version !== undefined && note !== undefined) changelog.push({ version, note });
    });
    const versions = changelog.map((entry) => entry.version);
    if (new Set(versions).size !== versions.length) problems.add("$.changelog", "lists a version twice");
  }

  if (problems.list.length > 0 || !main || license === undefined || !generatorConfig) throw new CheckFailure("config", problems.list);

  const packageVersion = bindingsVersion(main.version, revision as number);
  if (changelog[0] && changelog[0].version !== packageVersion) {
    problems.add("$.changelog[0].version", `the newest entry is ${changelog[0].version}, but this build's version is ${packageVersion}: add an entry for it`);
  }
  if (problems.list.length > 0) throw new CheckFailure("config", problems.list);

  return {
    ...main,
    license,
    entries,
    linked,
    generator: generatorConfig,
    revision: revision as number,
    runtime: { scripts },
    changelog,
    name: bindingsName(main.npm),
    packageVersion,
    dir,
  };
}

/** Reads and validates `libraries/index.json`. A duplicate of any kind is an error. */
export function parseIndex(text: string, file: string): IndexEntry[] {
  const problems = new Problems(file);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new CheckFailure("config", `${file}: not valid JSON: ${(error as Error).message}`);
  }
  const top = object(raw, "$", ["libraries"], problems);
  const entries: IndexEntry[] = [];
  if (top) {
    if (!Array.isArray(top.libraries)) {
      problems.add("$.libraries", "must be an array of { npm, name }");
    } else {
      top.libraries.forEach((item, index) => {
        const path = `$.libraries[${index}]`;
        const entry = object(item, path, ["npm", "name"], problems);
        if (!entry) return;
        const npm = string(entry, "npm", path, problems);
        const name = string(entry, "name", path, problems);
        if (npm === undefined || name === undefined) return;
        if (!isNpmName(npm)) return problems.add(`${path}.npm`, `${JSON.stringify(npm)} is not a valid npm package name`);
        const expected = bindingsName(npm);
        if (name !== expected) problems.add(`${path}.name`, `${JSON.stringify(name)} is not what D-47's rule gives for ${npm}: ${expected}`);
        entries.push({ npm, name });
      });
      // An array, not an object, because JSON.parse keeps the last of two equal keys and hides the duplicate.
      const seenNpm = new Map<string, number>();
      const seenName = new Map<string, string>();
      entries.forEach((entry, index) => {
        if (seenNpm.has(entry.npm)) problems.add(`$.libraries[${index}]`, `${entry.npm} is listed twice`);
        seenNpm.set(entry.npm, index);
        const other = seenName.get(entry.name);
        if (other !== undefined && other !== entry.npm) problems.add(`$.libraries[${index}]`, `${entry.npm} and ${other} both map to ${entry.name}`);
        seenName.set(entry.name, entry.npm);
      });
      const sorted = [...entries].sort((a, b) => (a.npm < b.npm ? -1 : a.npm > b.npm ? 1 : 0));
      if (entries.some((entry, index) => entry.npm !== sorted[index]?.npm)) problems.add("$.libraries", "must be sorted by npm name");
    }
  }
  if (problems.list.length > 0) throw new CheckFailure("config", problems.list);
  return entries;
}

export interface Repository {
  root: string;
  index: IndexEntry[];
  libraries: Library[];
}

export const INDEX_PATH = "libraries/index.json";

/**
 * Loads the index and every config and checks them against each other: each index entry has a config in
 * `libraries/<name>/` for the same npm package, and each config directory is in the index.
 */
export function loadRepository(root: string): Repository {
  const indexFile = join(root, INDEX_PATH);
  if (!existsSync(indexFile)) throw new CheckFailure("config", `${INDEX_PATH} does not exist in ${root}`);
  const index = parseIndex(readFileSync(indexFile, "utf8"), INDEX_PATH);

  const problems: string[] = [];
  const libraries: Library[] = [];
  const librariesDir = join(root, "libraries");
  const directories = readdirSync(librariesDir).filter((entry) => statSync(join(librariesDir, entry)).isDirectory());
  for (const directory of directories) {
    if (!index.some((entry) => entry.name === directory)) problems.push(`libraries/${directory}/ is not in ${INDEX_PATH}`);
  }
  for (const entry of index) {
    const dir = join(librariesDir, entry.name);
    const file = `libraries/${entry.name}/library.json`;
    if (!existsSync(join(dir, "library.json"))) {
      problems.push(`${INDEX_PATH} lists ${entry.npm}, but ${file} does not exist`);
      continue;
    }
    try {
      const library = parseLibrary(readFileSync(join(dir, "library.json"), "utf8"), file, dir);
      if (library.npm !== entry.npm) problems.push(`${file}: names ${library.npm}, but ${INDEX_PATH} puts ${entry.npm} here`);
      for (const [key, name] of Object.entries(RUNTIME_FILES)) {
        const path = join(dir, "runtime", name);
        if (!existsSync(path) || statSync(path).size === 0) problems.push(`libraries/${entry.name}/runtime/${name} (the runtime test's ${key}) is missing or empty`);
      }
      libraries.push(library);
    } catch (error) {
      if (error instanceof CheckFailure) problems.push(...error.problems);
      else throw error;
    }
  }
  if (problems.length > 0) throw new CheckFailure("config", problems);
  return { root, index, libraries };
}

export function findLibrary(repository: Repository, nameOrNpm: string): Library {
  const library = repository.libraries.find((item) => item.name === nameOrNpm || item.npm === nameOrNpm);
  if (!library) throw new CheckFailure("config", `no library ${JSON.stringify(nameOrNpm)} in ${INDEX_PATH}`);
  return library;
}
