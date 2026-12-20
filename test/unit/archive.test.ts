import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { create } from "tar";
import { afterEach, describe, expect, test } from "vitest";
import { ARCHIVE_MTIME, checkArchiveContents, createArchive, createTar, gzipDeterministic, isAllowedArchivePath } from "../../src/archive.ts";
import { CheckFailure } from "../../src/errors.ts";
import { listFiles } from "../../src/generator.ts";
import { rawTarGz, tempDir } from "../helpers.ts";

const enc = (text: string) => Buffer.from(text, "utf8");
const baseFiles = (): Map<string, Uint8Array> =>
  new Map<string, Uint8Array>([
    ["pubspec.yaml", enc("name: x\n")],
    ["LICENSE", enc("MIT")],
    ["README.md", enc("r\n")],
    ["CHANGELOG.md", enc("c\n")],
    ["lib/a.dart", enc("// a\n")],
    ["lib/geojson/index.dart", enc("// g\n")],
  ]);

const dirs: { cleanup(): void }[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) dir.cleanup(); });
const temp = () => { const dir = tempDir(); dirs.push(dir); return dir.path; };

async function contentsFailure(archive: Uint8Array): Promise<CheckFailure> {
  try {
    await checkArchiveContents(archive);
  } catch (error) {
    expect(error).toBeInstanceOf(CheckFailure);
    expect((error as CheckFailure).check).toBe("archive-contents");
    return error as CheckFailure;
  }
  throw new Error("the archive-contents check did not fail");
}

describe("the archive writer is deterministic", () => {
  test("the order the files were given in does not matter", () => {
    const forward = baseFiles();
    const backward = new Map([...forward].reverse());
    expect(createArchive(forward).sha256).toBe(createArchive(backward).sha256);
  });

  test("the file times on disk do not matter: the same files read at two different times make the same archive", () => {
    const dir = temp();
    mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "lib", "a.dart"), "// a\n");
    writeFileSync(join(dir, "pubspec.yaml"), "name: x\n");
    const read = () => new Map(listFiles(dir).map((path) => [path, Buffer.from(readFileSync(join(dir, path)))] as [string, Uint8Array]));
    const first = createArchive(read()).sha256;
    utimesSync(join(dir, "lib", "a.dart"), new Date(2001, 1, 1), new Date(2001, 1, 1));
    expect(createArchive(read()).sha256).toBe(first);
  });

  test("every entry has the fixed time, mode 0644, owner 0:0 and no owner name, as an independent reader sees it", () => {
    const dir = temp();
    writeFileSync(join(dir, "a.tar.gz"), createArchive(baseFiles()).gz);
    const listing = execFileSync("python3", ["-I", "-c", `
import tarfile, sys
for m in tarfile.open(sys.argv[1]):
    print(m.name, oct(m.mode), m.uid, m.gid, m.mtime, repr(m.uname), repr(m.gname), m.type.decode())
`, join(dir, "a.tar.gz")], { encoding: "utf8" }).trim().split("\n");
    expect(listing).toHaveLength(6);
    for (const line of listing) expect(line).toMatch(new RegExp(` 0o644 0 0 ${ARCHIVE_MTIME} '' '' 0$`));
  });

  test("entries are sorted by path in byte order", () => {
    const paths = [...new Set(Buffer.from(gunzipSync(createArchive(baseFiles()).gz)).toString("latin1").match(/(?:lib\/[a-z/]+\.dart|CHANGELOG\.md|LICENSE|README\.md|pubspec\.yaml)(?=\0)/g))];
    expect(paths).toEqual(["CHANGELOG.md", "LICENSE", "README.md", "lib/a.dart", "lib/geojson/index.dart", "pubspec.yaml"]);
  });

  test("the gzip header has no name, no time and a fixed operating-system byte", () => {
    const gz = gzipDeterministic(Buffer.from("hello"));
    expect([...gz.subarray(0, 10)]).toEqual([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0x02, 0x03]);
  });

  test("the bytes are pinned: a change to the compressor or the writer shows up here, and it would change every archive made afterwards", () => {
    // Released versions are never replaced, so this hash may change only with a decision about how old archives are handled.
    expect(createArchive(baseFiles()).sha256).toBe("0ad41a684a3b299b7af24e0db9cbf57ba3f5ff4cca9b596ebac9ed6a1b0b3b96");
    expect(createArchive(baseFiles()).tarSha256).toBe("5485a05bb6da9e9a6c7e80c53904b39dec21fdc8f4e3a7b318bfa6b28ba02f20");
  });

  test("system gzip and tar read it", () => {
    const dir = temp();
    const file = join(dir, "a.tar.gz");
    writeFileSync(file, createArchive(baseFiles()).gz);
    execFileSync("gzip", ["-t", file]);
    expect(execFileSync("tar", ["-tzf", file], { encoding: "utf8" }).trim().split("\n")).toEqual(["CHANGELOG.md", "LICENSE", "README.md", "lib/a.dart", "lib/geojson/index.dart", "pubspec.yaml"]);
  });

  test("a path too long for a plain tar header is refused, not written in an extended header", () => {
    const files = baseFiles();
    files.set(`lib/${"d/".repeat(150)}x.dart`, enc(""));
    expect(() => createArchive(files)).toThrow(/too long/);
  });

  test("a path of 101 to 255 bytes is split into prefix and name, and reads back whole", async () => {
    const files = baseFiles();
    const long = `lib/${"abcdefghij/".repeat(12)}x.dart`;
    files.set(long, enc("// x\n"));
    expect(await checkArchiveContents(createArchive(files).gz)).toContain(long);
  });
});

describe("the archive-contents check (BND1-3)", () => {
  test("passes the archive the build makes, and lists its paths", async () => {
    expect(await checkArchiveContents(createArchive(baseFiles()).gz)).toEqual(["CHANGELOG.md", "LICENSE", "README.md", "lib/a.dart", "lib/geojson/index.dart", "pubspec.yaml"]);
  });

  test.each([
    ["a hook/ directory", "hook/build.dart"],
    ["a bin/ directory", "bin/tool.dart"],
    ["a Dart file outside lib/", "tool/gen.dart"],
    ["a non-Dart file in lib/", "lib/data.json"],
    ["a build script at the root", "build.dart"],
    ["an analysis_options.yaml", "analysis_options.yaml"],
    ["a .dart_tool directory", ".dart_tool/package_config.json"],
    ["a native file", "lib/native.so"],
    ["a second README", "docs/README.md"],
  ])("fails %s", async (_label, path) => {
    const files = baseFiles();
    files.set(path, enc("x"));
    expect((await contentsFailure(createArchive(files).gz)).message).toContain(`${path} is not allowed`);
  });

  test.each(["pubspec.yaml", "LICENSE", "README.md", "CHANGELOG.md"])("fails when %s is missing", async (file) => {
    const files = baseFiles();
    files.delete(file);
    expect((await contentsFailure(createArchive(files).gz)).message).toContain(`${file} is missing`);
  });

  test("fails an archive with no Dart library", async () => {
    const files = baseFiles();
    files.delete("lib/a.dart");
    files.delete("lib/geojson/index.dart");
    expect((await contentsFailure(createArchive(files).gz)).message).toContain("no Dart library");
  });

  test("fails two paths that differ only in capitals, which a case-insensitive file system would merge", async () => {
    const files = baseFiles();
    files.set("lib/A.dart", enc("// A\n"));
    expect((await contentsFailure(createArchive(files).gz)).message).toMatch(/differ only in capitals/);
  });

  test("fails a path that climbs out of the package", async () => {
    const error = await contentsFailure(rawTarGz([{ name: "../evil.dart", data: "x" }]));
    expect(error.message).toMatch(/unsafe path/);
  });

  test("fails an absolute path", async () => {
    expect((await contentsFailure(rawTarGz([{ name: "/etc/passwd", data: "x" }]))).message).toMatch(/unsafe path/);
  });

  test.each([
    ["a symbolic link", "2"],
    ["a hard link", "1"],
    ["a character device", "3"],
  ])("fails %s, even when its name is allowed", async (_label, type) => {
    const entries = [{ name: "lib/a.dart", type, linkname: "/etc/passwd" }, { name: "pubspec.yaml", data: "x" }];
    expect((await contentsFailure(rawTarGz(entries))).message).toMatch(/only regular files and directories are allowed/);
  });

  test("fails a symbolic link made by a real tar, not only one written by hand", async () => {
    const dir = temp();
    mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "pubspec.yaml"), "x");
    symlinkSync("/etc/passwd", join(dir, "lib", "a.dart"));
    await create({ file: join(dir, "out.tgz"), gzip: true, cwd: dir }, ["lib", "pubspec.yaml"]);
    expect((await contentsFailure(readFileSync(join(dir, "out.tgz")))).message).toMatch(/SymbolicLink/);
  });

  test("fails an executable file", async () => {
    expect((await contentsFailure(rawTarGz([...[...baseFiles()].map(([name, data]) => ({ name, data: Buffer.from(data).toString() })), { name: "lib/b.dart", data: "x", mode: 0o755 }]))).message).toMatch(/permission bits 755, expected 644/);
  });

  test("fails data that is not an archive", async () => {
    expect((await contentsFailure(Buffer.from("this is not a tar file"))).message).toMatch(/has no entries: it is empty, or it is not a tar archive/);
  });

  test("the allow-list in one place", () => {
    expect(isAllowedArchivePath("lib/a/b.dart")).toBe(true);
    expect(isAllowedArchivePath("lib/a/b.js")).toBe(false);
    expect(isAllowedArchivePath("lib/../a.dart")).toBe(false);
    expect(isAllowedArchivePath("pubspec.lock")).toBe(false);
  });

  test("createTar alone gives the same bytes every time", () => {
    expect(createTar(baseFiles()).equals(createTar(baseFiles()))).toBe(true);
  });
});
