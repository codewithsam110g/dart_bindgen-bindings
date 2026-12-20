import { deflateSync } from "fflate";
import { crc32, gunzipSync } from "node:zlib";
import { CheckFailure } from "./errors.ts";
import { sha256Hex } from "./npm.ts";
import { readTarGz } from "./tarball.ts";

/**
 * The same constant `npm pack` gives every file (1985-10-26T08:15:00Z). Any fixed value does; this one is
 * recognisable and is not 0, which some tools show as a missing time.
 */
export const ARCHIVE_MTIME = 499162500;
const BLOCK = 512;

/** What D-47 lets an archive hold: Dart libraries under `lib/`, and these four files. Nothing else. */
export const ARCHIVE_ROOT_FILES = ["pubspec.yaml", "LICENSE", "README.md", "CHANGELOG.md"] as const;
const LIB_FILE = /^lib\/(?:[A-Za-z0-9_.@+-]+\/)*[A-Za-z0-9_.@+-]+\.dart$/;
// The pattern above also matches ".." and "." as a directory name, so those are ruled out by their own test.
const DOT_SEGMENT = /(?:^|\/)\.{1,2}(?:\/|$)/;

function octal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, "0") + "\0";
}

function field(target: Uint8Array, offset: number, width: number, text: string): void {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length > width) throw new Error(`tar field too long: ${text}`);
  target.set(bytes, offset);
}

/** Splits a path into ustar's `prefix` and `name`, or throws: this writer has no extended headers, on purpose. */
function splitPath(path: string): { prefix: string; name: string } {
  const bytes = Buffer.byteLength(path, "utf8");
  if (bytes <= 100) return { prefix: "", name: path };
  for (let slash = path.indexOf("/"); slash !== -1; slash = path.indexOf("/", slash + 1)) {
    const prefix = path.slice(0, slash);
    const name = path.slice(slash + 1);
    if (Buffer.byteLength(prefix, "utf8") <= 155 && Buffer.byteLength(name, "utf8") <= 100) return { prefix, name };
  }
  throw new Error(`path too long for a plain tar header: ${path}`);
}

function header(path: string, size: number): Uint8Array {
  const block = new Uint8Array(BLOCK);
  const { prefix, name } = splitPath(path);
  field(block, 0, 100, name);
  field(block, 100, 8, octal(0o644, 8)); // mode: the same for every file
  field(block, 108, 8, octal(0, 8)); // uid
  field(block, 116, 8, octal(0, 8)); // gid
  field(block, 124, 12, octal(size, 12));
  field(block, 136, 12, octal(ARCHIVE_MTIME, 12));
  block.fill(0x20, 148, 156); // the checksum counts its own field as spaces
  field(block, 156, 1, "0"); // a regular file
  field(block, 257, 6, "ustar\0");
  field(block, 263, 2, "00");
  // uname and gname stay empty: no machine's user names get into an archive
  field(block, 329, 8, octal(0, 8)); // device major
  field(block, 337, 8, octal(0, 8)); // device minor
  field(block, 345, 155, prefix);
  let sum = 0;
  for (const byte of block) sum += byte;
  field(block, 148, 8, sum.toString(8).padStart(6, "0") + "\0 ");
  return block;
}

/** Byte order of the paths in the archive: plain code-unit order, the same on every machine and locale. */
export function comparePaths(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

/**
 * A tar archive of files. Entries are sorted by path; every file has mode 0644, owner 0:0 and no owner name,
 * the fixed time above, and there are no directory entries. Nothing about the machine, the clock or the order
 * the files were found in reaches the bytes.
 */
export function createTar(files: ReadonlyMap<string, Uint8Array>): Buffer {
  const parts: Uint8Array[] = [];
  for (const path of [...files.keys()].sort(comparePaths)) {
    const data = files.get(path)!;
    parts.push(header(path, data.length), data);
    const padding = (BLOCK - (data.length % BLOCK)) % BLOCK;
    if (padding > 0) parts.push(new Uint8Array(padding));
  }
  parts.push(new Uint8Array(BLOCK * 2)); // end of archive
  return Buffer.concat(parts);
}

/**
 * Gzip written by hand: our own 10-byte header (no file name, time 0, the operating-system byte fixed at 3,
 * Unix, whatever machine builds it), a deflate stream, and the checksum and length.
 *
 * The deflate stream comes from fflate, which is plain JavaScript, and not from `node:zlib`. The bytes zlib
 * writes depend on which zlib it is: Node's own copy (a Chromium fork) and the system zlib give different
 * streams for the same input at the same level (measured on this repository's Leaflet archive: 26,398 and 26,348
 * bytes), so an archive made with `node:zlib` could not be rebuilt by someone whose Node was built differently.
 * fflate's output depends only on its version and these options, and the lockfile pins the version. The build
 * also records the hash of the uncompressed tar, which depends on no compressor at all.
 */
export function gzipDeterministic(data: Uint8Array): Buffer {
  const header = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0x02, 0x03]); // XFL 2 = best compression
  const body = Buffer.from(deflateSync(data, { level: 9, mem: 12 }));
  const trailer = Buffer.alloc(8);
  trailer.writeUInt32LE(crc32(data) >>> 0, 0);
  trailer.writeUInt32LE(data.length % 2 ** 32, 4);
  return Buffer.concat([header, body, trailer]);
}

export interface Archive {
  /** The `.tar.gz`: what is uploaded, listed and hashed by `pub`. */
  gz: Buffer;
  /** The tar inside it. */
  tar: Buffer;
  sha256: string;
  tarSha256: string;
}

export function createArchive(files: ReadonlyMap<string, Uint8Array>): Archive {
  const tar = createTar(files);
  const gz = gzipDeterministic(tar);
  // The framing is hand-made, so prove every archive decompresses to the tar it was made from.
  if (Buffer.compare(gunzipSync(gz), tar) !== 0) throw new Error("internal error: the gzip framing does not round-trip");
  return { gz, tar, sha256: sha256Hex(gz), tarSha256: sha256Hex(tar) };
}

/** Is this archive path one D-47 allows? */
export function isAllowedArchivePath(path: string): boolean {
  return (ARCHIVE_ROOT_FILES as readonly string[]).includes(path) || (LIB_FILE.test(path) && !DOT_SEGMENT.test(path));
}

/**
 * BND1-3: the archive holds only `lib/**\/*.dart`, `pubspec.yaml`, `LICENSE`, `README.md` and `CHANGELOG.md`.
 * It checks the archive as written, read back, not the list the build meant to put in it. Entries that are not
 * regular files fail too, and so do two paths that differ only in capitals, which a case-insensitive file system
 * would merge into one.
 */
export async function checkArchiveContents(archive: Uint8Array): Promise<string[]> {
  const files = await readTarGz(archive, { check: "archive-contents" });
  const problems: string[] = [];
  const paths = [...files.keys()];
  for (const path of paths) {
    if (!isAllowedArchivePath(path)) problems.push(`${path} is not allowed in an archive`);
  }
  for (const required of ARCHIVE_ROOT_FILES) {
    if (!files.has(required)) problems.push(`${required} is missing`);
  }
  if (!paths.some((path) => path.startsWith("lib/") && path.endsWith(".dart"))) problems.push("there is no Dart library under lib/");
  const folded = new Map<string, string>();
  for (const path of paths) {
    const key = path.toLowerCase();
    const other = folded.get(key);
    if (other !== undefined) problems.push(`${path} and ${other} differ only in capitals`);
    folded.set(key, path);
  }
  for (const [path, file] of files) {
    if (file.mode !== undefined && file.mode !== 0o644) problems.push(`${path} has permission bits ${file.mode.toString(8)}, expected 644`);
  }
  if (problems.length > 0) throw new CheckFailure("archive-contents", problems);
  return paths.sort(comparePaths);
}
