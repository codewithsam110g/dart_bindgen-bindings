import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CheckFailure } from "./errors.ts";
import type { PackageRef } from "./config.ts";

export const DEFAULT_REGISTRY = "https://registry.npmjs.org";

/** The sha512 integrity string npm shows for these bytes. */
export function sha512Integrity(bytes: Uint8Array): string {
  return `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Where npm's registry keeps a version's tarball: `<registry>/<name>/-/<unscoped name>-<version>.tgz`. */
export function tarballUrl(registry: string, npm: string, version: string): string {
  const unscoped = npm.startsWith("@") ? npm.slice(npm.indexOf("/") + 1) : npm;
  return `${registry.replace(/\/+$/, "")}/${npm}/-/${unscoped}-${version}.tgz`;
}

export interface FetchOptions {
  /** The registry to ask; a test points this at a local server. */
  registry?: string;
  /** A directory of tarballs named by their integrity. Optional; entries are checked again on every use. */
  cacheDir?: string;
  /** Replaces `fetch`, for tests. */
  fetcher?: typeof fetch;
}

function cachePath(cacheDir: string, integrity: string): string {
  // The integrity is base64; the file name must be safe and the same on every file system.
  return join(cacheDir, `${Buffer.from(integrity.slice("sha512-".length), "base64").toString("hex")}.tgz`);
}

function verify(ref: PackageRef, bytes: Uint8Array, source: string): void {
  const actual = sha512Integrity(bytes);
  if (actual !== ref.integrity) {
    throw new CheckFailure("integrity", [
      `${ref.npm}@${ref.version} from ${source} does not match the recorded integrity`,
      `recorded: ${ref.integrity}`,
      `actual:   ${actual}`,
    ]);
  }
}

/**
 * Fetches the tarball of one exact version and checks it against the recorded integrity hash. Nothing the
 * registry says about the package is used except the bytes, so a registry that serves the wrong ones fails here.
 */
export async function fetchTarball(ref: PackageRef, options: FetchOptions = {}): Promise<Uint8Array> {
  const registry = options.registry ?? process.env.BINDINGS_NPM_REGISTRY ?? DEFAULT_REGISTRY;
  const fetcher = options.fetcher ?? fetch;

  const cached = options.cacheDir ? cachePath(options.cacheDir, ref.integrity) : undefined;
  if (cached && existsSync(cached)) {
    const bytes = readFileSync(cached);
    if (sha512Integrity(bytes) === ref.integrity) return bytes;
    rmSync(cached, { force: true }); // a damaged cache entry is not an error, it is a miss
  }

  const url = tarballUrl(registry, ref.npm, ref.version);
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetcher(url, { headers: { accept: "application/octet-stream" } });
      if (response.status >= 500) throw new Error(`${url}: HTTP ${response.status}`);
      if (!response.ok) throw new CheckFailure("integrity", `${ref.npm}@${ref.version}: ${url} answered HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      verify(ref, bytes, url);
      if (cached) {
        mkdirSync(dirname(cached), { recursive: true });
        const temporary = `${cached}.${process.pid}.tmp`;
        writeFileSync(temporary, bytes);
        renameSync(temporary, cached);
      }
      return bytes;
    } catch (error) {
      if (error instanceof CheckFailure) throw error; // a wrong hash or a missing version is final
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
  throw new CheckFailure("integrity", `${ref.npm}@${ref.version}: could not fetch ${url}: ${(lastError as Error).message}`);
}
