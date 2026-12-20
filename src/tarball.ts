import { entries } from "tar";
import { CheckFailure } from "./errors.ts";

const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024 * 1024;
const MAX_ENTRIES = 50_000;

/** One regular file read from a tar archive. */
export interface TarFile {
  path: string;
  mode: number | undefined;
  data: Uint8Array;
}

export interface ReadOptions {
  /** Which check an unreadable or unsafe archive fails. */
  check: "extraction" | "archive-contents";
  /** Remove the first path part of every entry (npm puts a package under `package/`, or under its name). */
  stripFirst?: boolean;
  /** Decide from the path alone whether a file's content is needed. A file that is not wanted is skipped unread. */
  want?: (path: string) => boolean;
  /** Limits, for tests; the defaults are what a real tarball needs with room to spare. */
  maxFileBytes?: number;
  maxTotalBytes?: number;
}

/**
 * The one place archives are read, for npm's tarballs and for our own. It extracts nothing to disk. Every
 * entry's path is checked, and a link, device or anything that is not a regular file or a directory is an error:
 * an entry like that can only be there to be followed somewhere it should not go.
 */
export async function readTarGz(bytes: Uint8Array, options: ReadOptions): Promise<Map<string, TarFile>> {
  const fail = (message: string): never => {
    throw new CheckFailure(options.check, message);
  };
  const maxFile = options.maxFileBytes ?? MAX_FILE_BYTES;
  const maxTotal = options.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const files = new Map<string, TarFile>();
  let total = 0;
  let count = 0;
  let prefix: string | undefined;
  try {
    for await (const entry of entries(bytes, { maxDecompressionRatio: 1000 })) {
      if (++count > MAX_ENTRIES) fail(`the archive has more than ${MAX_ENTRIES} entries`);
      let path = entry.path;
      if (path.includes("\0") || path.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) fail(`unsafe path ${JSON.stringify(path)}`);
      const type = entry.type;
      if (type === "Directory") continue;
      if (type !== "File") fail(`${JSON.stringify(path)} is a ${type}; only regular files and directories are allowed`);
      if (options.stripFirst) {
        const slash = path.indexOf("/");
        if (slash <= 0) fail(`${JSON.stringify(path)} is not inside the package directory`);
        const first = path.slice(0, slash);
        if (prefix === undefined) prefix = first;
        else if (prefix !== first) fail(`${JSON.stringify(path)} is outside the package directory ${JSON.stringify(prefix)}`);
        path = path.slice(slash + 1);
      }
      const parts = path.split("/");
      if (parts.some((part) => part === ".." || part === "." || part === "")) fail(`unsafe path ${JSON.stringify(entry.path)}`);
      if (entry.size > maxFile) fail(`${JSON.stringify(path)} is larger than ${maxFile} bytes`);
      total += entry.size;
      if (total > maxTotal) fail(`the archive holds more than ${maxTotal} bytes`);
      if (files.has(path)) fail(`${JSON.stringify(path)} appears twice`);
      const data = options.want && !options.want(path) ? new Uint8Array(0) : await entry.bytes();
      files.set(path, { path, mode: entry.mode, data });
    }
  } catch (error) {
    if (error instanceof CheckFailure) throw error;
    throw new CheckFailure(options.check, `the archive could not be read: ${(error as Error).message}`);
  }
  // The reader treats bytes that are not a tar archive as an archive with nothing in it.
  if (count === 0) fail("the archive has no entries: it is empty, or it is not a tar archive");
  return files;
}

/** The files of an npm tarball that the generator can need: typings, `package.json` and licence texts. */
export function isGenerationInput(path: string): boolean {
  if (path.split("/").includes("node_modules")) return false; // every typings input is recorded, not bundled
  if (/\.d\.(?:ts|mts|cts)$/.test(path)) return true;
  if (path === "package.json") return true;
  return /^(?:LICENSE|LICENCE|NOTICE|COPYING)(?:\.[A-Za-z]+)?$/i.test(path);
}

/** Extracts only what generation needs from an npm tarball, into memory. */
export async function extractTypings(tarball: Uint8Array): Promise<Map<string, Uint8Array>> {
  const all = await readTarGz(tarball, { check: "extraction", stripFirst: true, want: isGenerationInput });
  const wanted = new Map<string, Uint8Array>();
  for (const [path, file] of all) if (isGenerationInput(path)) wanted.set(path, file.data);
  return wanted;
}

/** Extracts named files from an npm tarball (the runtime test's browser builds). */
export async function extractFiles(tarball: Uint8Array, paths: string[]): Promise<Map<string, Uint8Array>> {
  const all = await readTarGz(tarball, { check: "extraction", stripFirst: true, want: (path) => paths.includes(path) });
  const found = new Map<string, Uint8Array>();
  for (const path of paths) {
    const file = all.get(path);
    if (!file) throw new CheckFailure("extraction", `the package has no ${path}`);
    found.set(path, file.data);
  }
  return found;
}

/**
 * Extracts every file under a directory of an npm tarball, into memory (the runtime test's AMD builds: their
 * loaders fetch the modules from the page's server, so the whole tree has to be there). Only the files under
 * the directory are read; the rest of the archive is walked, not held.
 */
export async function extractDir(tarball: Uint8Array, dir: string): Promise<Map<string, Uint8Array>> {
  if (dir === "" || dir.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new CheckFailure("extraction", `${JSON.stringify(dir)} is not a directory path inside the package`);
  }
  const prefix = `${dir}/`;
  const all = await readTarGz(tarball, { check: "extraction", stripFirst: true, want: (path) => path.startsWith(prefix) });
  const found = new Map<string, Uint8Array>();
  for (const path of all.keys()) {
    if (path.startsWith(prefix)) found.set(path, all.get(path)!.data);
  }
  if (found.size === 0) throw new CheckFailure("extraction", `the package has no files under ${dir}`);
  return found;
}
