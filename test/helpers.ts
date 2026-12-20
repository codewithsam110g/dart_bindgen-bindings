import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gzipDeterministic, createTar } from "../src/archive.ts";
import { parseLibrary, type Library } from "../src/config.ts";
import type { Generator } from "../src/generator.ts";
import { sha512Integrity } from "../src/npm.ts";
import { startStaticServer, type RunningServer } from "../src/serve.ts";

/** A temporary directory with no `node_modules` above it, removed by `cleanup()`. */
export function tempDir(prefix = "bindings-test-"): { path: string; cleanup(): void } {
  const path = mkdtempSync(join(realpathSync(tmpdir()), prefix));
  return { path, cleanup: () => rmSync(path, { recursive: true, force: true }) };
}

export interface RawEntry {
  name: string;
  /** tar type flag: "0" file, "1" hard link, "2" symbolic link, "3" character device, "5" directory. */
  type?: string;
  data?: string;
  linkname?: string;
  mode?: number;
  /** A size to write in the header instead of the data's length, for an entry that claims to be huge. */
  declaredSize?: number;
}

/** A tar.gz with exactly the entries given, however unsafe: the writer in `src/` refuses to make these. */
export function rawTarGz(entries: RawEntry[]): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    const data = Buffer.from(entry.data ?? "", "utf8");
    const block = Buffer.alloc(512);
    block.write(entry.name, 0, 100, "utf8");
    block.write((entry.mode ?? 0o644).toString(8).padStart(7, "0") + "\0", 100, 8, "ascii");
    block.write("0000000\0", 108, 8, "ascii");
    block.write("0000000\0", 116, 8, "ascii");
    block.write((entry.declaredSize ?? data.length).toString(8).padStart(11, "0") + "\0", 124, 12, "ascii");
    block.write("00000000000\0", 136, 12, "ascii");
    block.fill(0x20, 148, 156);
    block.write(entry.type ?? "0", 156, 1, "ascii");
    if (entry.linkname) block.write(entry.linkname, 157, 100, "utf8");
    block.write("ustar\0", 257, 6, "ascii");
    block.write("00", 263, 2, "ascii");
    let sum = 0;
    for (const byte of block) sum += byte;
    block.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
    parts.push(block, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return gzipDeterministic(Buffer.concat(parts));
}

/** An npm-style tarball: every file under `package/` (or another first directory, as DefinitelyTyped uses). */
export function npmTarball(files: Record<string, string>, directory = "package"): Buffer {
  const map = new Map<string, Uint8Array>();
  for (const [path, text] of Object.entries(files)) map.set(`${directory}/${path}`, Buffer.from(text, "utf8"));
  return gzipDeterministic(createTar(map));
}

export const MIT_TEXT = `MIT License

Copyright (c) Example

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
`;

export const GPL_TEXT = `GNU GENERAL PUBLIC LICENSE
Version 3, 29 June 2007

Everyone is permitted to copy and distribute verbatim copies of this license document.
`;

/** A fixture npm package: its tarball and the integrity npm would show for it. */
export interface FixturePackage {
  npm: string;
  version: string;
  tarball: Buffer;
  integrity: string;
}

export function fixturePackage(npm: string, version: string, files: Record<string, string>, directory = "package"): FixturePackage {
  const tarball = npmTarball(files, directory);
  return { npm, version, tarball, integrity: sha512Integrity(tarball) };
}

/** The typings package most tests build from: one entry file, a package.json and an MIT licence. */
export function typingsPackage(overrides: { license?: string; licenseText?: string | null; packageLicense?: unknown; extra?: Record<string, string> } = {}): FixturePackage {
  const files: Record<string, string> = {
    "package.json": JSON.stringify({ name: "fixture-lib", version: "1.2.3", license: overrides.packageLicense ?? overrides.license ?? "MIT" }),
    "index.d.ts": "export declare function add(a: number, b: number): number;\n",
    "index.js": "module.exports = {};\n", // not typings: must not be extracted
    "dist/lib.js": "globalThis.Fixture = function () { this.size = 3; };\n", // the browser build the runtime test loads
    "node_modules/inner/index.d.ts": "export declare const inner: number;\n", // a bundled dependency: not recorded, not extracted
    ...(overrides.extra ?? {}),
  };
  if (overrides.licenseText !== null) files.LICENSE = overrides.licenseText ?? MIT_TEXT;
  return fixturePackage("fixture-lib", "1.2.3", files);
}

/** A local npm registry: serves each tarball where `tarballUrl` looks for it. */
export async function registryFor(packages: FixturePackage[], root: string): Promise<RunningServer> {
  for (const item of packages) {
    const unscoped = item.npm.startsWith("@") ? item.npm.slice(item.npm.indexOf("/") + 1) : item.npm;
    const file = join(root, item.npm, "-", `${unscoped}-${item.version}.tgz`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, item.tarball);
  }
  return startStaticServer({ root });
}

export interface FixtureConfig {
  main: FixturePackage;
  license?: string;
  linked?: { pkg: FixturePackage; license: string }[];
  runtime?: FixturePackage;
  revision?: number;
}

/** A valid library config for the fixture packages, parsed the way a real one is. */
export function fixtureLibrary(config: FixtureConfig, dir: string): Library {
  const revision = config.revision ?? 0;
  const [major, minor] = config.main.version.split(".");
  const runtime = config.runtime ?? config.main;
  const text = JSON.stringify({
    npm: config.main.npm,
    version: config.main.version,
    integrity: config.main.integrity,
    license: config.license ?? "MIT",
    entries: ["index.d.ts"],
    linked: (config.linked ?? []).map(({ pkg, license }) => ({ npm: pkg.npm, version: pkg.version, integrity: pkg.integrity, license })),
    generator: { version: "2.0.0" },
    revision,
    runtime: { scripts: [{ npm: runtime.npm, version: runtime.version, integrity: runtime.integrity, file: "dist/lib.js" }] },
    changelog: [{ version: `${major}.${minor}.${revision}`, note: "Fixture release." }],
  });
  return parseLibrary(text, "fixture/library.json", dir);
}

/**
 * A stand-in for `dart_bindgen`'s CLI: a Node script that reads `-d` and `-o` like the real one and writes one
 * Dart file per input. `mode` picks what it does wrong, if anything.
 */
export function fakeGenerator(directory: string, mode: "good" | "clock" | "random" | "writes-json" | "fails" | "reads-cwd" | "odd-name" = "good", source?: string): Generator {
  const cli = join(directory, `fake-cli-${mode}-${source ? createHash("sha256").update(source).digest("hex").slice(0, 8) : "default"}.mjs`);
  const body = `
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
const args = process.argv.slice(2);
const inputs = [], out = [];
for (let i = 0; i < args.length; i++) { if (args[i] === "-d") inputs.push(args[++i]); else if (args[i] === "-o") out.push(args[++i]); }
if (${JSON.stringify(mode)} === "fails") { console.error("TS2304: Cannot find name 'x'"); process.exit(1); }
mkdirSync(out[0], { recursive: true });
for (const input of inputs) {
  const name = basename(input).replace(/\\.d\\.(m|c)?ts$/, "");
  let extra = "";
  if (${JSON.stringify(mode)} === "clock") extra = "// built at " + Date.now() + "\\n";
  if (${JSON.stringify(mode)} === "random") extra = "// seed " + Math.random() + "\\n";
  if (${JSON.stringify(mode)} === "reads-cwd") extra = "// from " + process.cwd() + "\\n";
  const body = ${JSON.stringify(source ?? null)} ?? ("// Generated by the fake generator\\nlibrary " + name + ";\\n");
  writeFileSync(join(out[0], name + ".dart"), body + extra);
  if (${JSON.stringify(mode)} === "odd-name") writeFileSync(join(out[0], "has space.dart"), body);
}
if (${JSON.stringify(mode)} === "writes-json") writeFileSync(join(out[0], "report.json"), "{}");
`;
  writeFileSync(cli, body);
  return { mode: "dev", cli, reportedVersion: "0.0.0-fake" };
}
