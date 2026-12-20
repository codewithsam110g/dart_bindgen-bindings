import { describe, expect, test } from "vitest";
import { CheckFailure } from "../../src/errors.ts";
import { extractFiles, extractTypings, isGenerationInput, readTarGz } from "../../src/tarball.ts";
import { npmTarball, rawTarGz, typingsPackage } from "../helpers.ts";

async function failure(run: () => Promise<unknown>): Promise<CheckFailure> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(CheckFailure);
    expect((error as CheckFailure).check).toBe("extraction");
    return error as CheckFailure;
  }
  throw new Error("extraction did not fail");
}

describe("extracting typings from an npm tarball", () => {
  test("takes the typings, package.json and licence files, and nothing else", async () => {
    const files = await extractTypings(typingsPackage({ extra: { NOTICE: "n", "README.md": "r", "dist/lib.js.map": "{}", "dist/types.d.mts": "x" } }).tarball);
    expect([...files.keys()].sort()).toEqual(["LICENSE", "NOTICE", "dist/types.d.mts", "index.d.ts", "package.json"]);
  });

  test("leaves a bundled node_modules alone: every typings input is recorded, not found inside another package", async () => {
    const files = await extractTypings(typingsPackage().tarball);
    expect([...files.keys()].some((path) => path.includes("node_modules"))).toBe(false);
  });

  test("strips the first directory whatever it is called (DefinitelyTyped uses the package name, npm uses package)", async () => {
    const files = await extractTypings(npmTarball({ "index.d.ts": "x", "package.json": "{}" }, "leaflet"));
    expect([...files.keys()].sort()).toEqual(["index.d.ts", "package.json"]);
  });

  test("extractFiles gives the named files and fails when one is not there", async () => {
    const tarball = npmTarball({ "dist/lib.js": "console.log(1)", "other.js": "x" });
    expect(Buffer.from((await extractFiles(tarball, ["dist/lib.js"])).get("dist/lib.js")!).toString()).toBe("console.log(1)");
    expect((await failure(() => extractFiles(tarball, ["dist/missing.js"]))).message).toMatch(/has no dist\/missing\.js/);
  });

  test.each([
    ["index.d.ts", true], ["dist/types.d.mts", true], ["a/b/c.d.cts", true], ["package.json", true], ["LICENSE", true],
    ["LICENSE.md", true], ["licence.txt", true], ["NOTICE", true], ["COPYING", true],
    ["index.js", false], ["dist/lib.js.map", false], ["README.md", false], ["docs/package.json", false],
    ["node_modules/x/index.d.ts", false], ["a/node_modules/x/index.d.ts", false], ["tsconfig.json", false],
  ])("%s is generation input: %s", (path, expected) => {
    expect(isGenerationInput(path)).toBe(expected);
  });
});

describe("hostile tarballs fail the extraction check", () => {
  const wrap = (name: string, extra: object = {}) => rawTarGz([{ name, data: "x", ...extra }]);

  test.each([
    ["a path that climbs out with ..", "package/../../evil.d.ts"],
    ["a path with a dot part", "package/./index.d.ts"],
    ["a path with an empty part", "package//index.d.ts"],
    ["a path with a backslash", "package\\..\\evil.d.ts"],
    ["an absolute path", "/etc/evil.d.ts"],
    ["a drive path", "C:/evil.d.ts"],
  ])("refuses %s", async (_label, name) => {
    expect((await failure(() => extractTypings(wrap(name)))).message).toMatch(/unsafe path|not inside the package directory/);
  });

  test.each([
    ["a symbolic link", "2"],
    ["a hard link", "1"],
    ["a character device", "3"],
    ["a block device", "4"],
    ["a fifo", "6"],
  ])("refuses %s, named like typings", async (_label, type) => {
    const tarball = rawTarGz([{ name: "package/index.d.ts", type, linkname: "../../../etc/passwd" }]);
    expect((await failure(() => extractTypings(tarball))).message).toMatch(/only regular files and directories are allowed/);
  });

  test("refuses entries in two different top directories", async () => {
    const tarball = rawTarGz([{ name: "package/index.d.ts", data: "x" }, { name: "other/evil.d.ts", data: "x" }]);
    expect((await failure(() => extractTypings(tarball))).message).toMatch(/outside the package directory/);
  });

  test("refuses a file at the top, outside any package directory", async () => {
    expect((await failure(() => extractTypings(rawTarGz([{ name: "index.d.ts", data: "x" }])))).message).toMatch(/not inside the package directory/);
  });

  test("refuses the same path twice", async () => {
    const tarball = rawTarGz([{ name: "package/index.d.ts", data: "a" }, { name: "package/index.d.ts", data: "b" }]);
    expect((await failure(() => extractTypings(tarball))).message).toMatch(/appears twice/);
  });

  test("refuses bytes that are not a tarball", async () => {
    await failure(() => extractTypings(Buffer.from("not a tarball at all")));
    await failure(() => extractTypings(Buffer.alloc(0)));
  });

  test("refuses a truncated archive", async () => {
    const tarball = typingsPackage().tarball;
    await failure(() => extractTypings(tarball.subarray(0, Math.floor(tarball.length / 2))));
  });

  test("a file that claims to be larger than 64 MiB is refused from its header, before any of it is read", async () => {
    const tarball = rawTarGz([{ name: "package/big.d.ts", declaredSize: 100 * 1024 * 1024 }]);
    expect((await failure(() => extractTypings(tarball))).message).toMatch(/larger than 67108864 bytes/);
  });

  test("an archive whose files add up to more than the total limit is refused", async () => {
    const tarball = rawTarGz([{ name: "package/a.d.ts", data: "123456" }, { name: "package/b.d.ts", data: "123456" }]);
    await expect(readTarGz(tarball, { check: "extraction", stripFirst: true, maxTotalBytes: 10 })).rejects.toThrow(/holds more than 10 bytes/);
  });

  test("a gzip bomb is refused by the reader's decompression ratio, not read to the end", async () => {
    // 64 MiB of zeros compress to about 64 KB, a ratio near 1030, past the limit of 1000. The size limits are
    // lifted here so that it is the ratio, and nothing else, that stops it.
    const bomb = rawTarGz([{ name: "package/zeros.d.ts", data: "\0".repeat(64 * 1024 * 1024) }]);
    expect(bomb.length).toBeLessThan(100_000);
    const error = await readTarGz(bomb, { check: "extraction", stripFirst: true, maxFileBytes: Infinity, maxTotalBytes: Infinity, want: () => true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CheckFailure);
    expect((error as CheckFailure).message).toMatch(/max decompression ratio exceeded/);
  });
});
