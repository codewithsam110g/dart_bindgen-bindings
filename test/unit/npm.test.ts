import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { CheckFailure } from "../../src/errors.ts";
import { fetchTarball, sha256Hex, sha512Integrity, tarballUrl } from "../../src/npm.ts";
import { registryFor, tempDir, typingsPackage } from "../helpers.ts";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const fn of cleanups.splice(0)) await fn(); });

describe("tarball URLs", () => {
  test("a plain package", () => {
    expect(tarballUrl("https://registry.npmjs.org", "h3-js", "4.5.0")).toBe("https://registry.npmjs.org/h3-js/-/h3-js-4.5.0.tgz");
  });
  test("a scoped package uses its unscoped name in the file", () => {
    expect(tarballUrl("https://registry.npmjs.org/", "@types/leaflet", "1.9.23")).toBe("https://registry.npmjs.org/@types/leaflet/-/leaflet-1.9.23.tgz");
  });
});

describe("hashes", () => {
  test("sha512Integrity is npm's format", () => {
    expect(sha512Integrity(Buffer.from("abc"))).toBe("sha512-3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==");
  });
  test("sha256Hex of abc", () => {
    expect(sha256Hex(Buffer.from("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("fetching a tarball and verifying it against the recorded integrity (BND1-2)", () => {
  async function setup() {
    const dir = tempDir();
    const pkg = typingsPackage();
    const server = await registryFor([pkg], join(dir.path, "registry"));
    cleanups.push(() => server.close(), dir.cleanup);
    return { dir, pkg, server };
  }

  test("returns the bytes when the hash matches", async () => {
    const { pkg, server } = await setup();
    const bytes = await fetchTarball(pkg, { registry: server.url });
    expect(Buffer.from(bytes).equals(pkg.tarball)).toBe(true);
  });

  test("fails with both hashes when the registry serves other bytes than the recorded ones", async () => {
    const { pkg, server } = await setup();
    const tampered = { ...pkg, integrity: sha512Integrity(Buffer.from("something else")) };
    const error = await fetchTarball(tampered, { registry: server.url }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CheckFailure);
    expect((error as CheckFailure).check).toBe("integrity");
    expect((error as CheckFailure).message).toContain(tampered.integrity);
    expect((error as CheckFailure).message).toContain(pkg.integrity);
  });

  test("fails for a version the registry does not have, without retrying into a hang", async () => {
    const { pkg, server } = await setup();
    const error = await fetchTarball({ ...pkg, version: "9.9.9" }, { registry: server.url }).catch((e: unknown) => e);
    expect((error as CheckFailure).check).toBe("integrity");
    expect((error as CheckFailure).message).toMatch(/HTTP 404/);
  });

  test("a verified download is cached by its hash, and the cache is used without the network", async () => {
    const { dir, pkg, server } = await setup();
    const cacheDir = join(dir.path, "cache");
    await fetchTarball(pkg, { registry: server.url, cacheDir });
    expect(readdirSync(cacheDir)).toHaveLength(1);
    await server.close(); // from here on there is no registry
    const again = await fetchTarball(pkg, { registry: server.url, cacheDir });
    expect(Buffer.from(again).equals(pkg.tarball)).toBe(true);
  });

  test("a damaged cache entry is not trusted: it is fetched again and replaced", async () => {
    const { dir, pkg, server } = await setup();
    const cacheDir = join(dir.path, "cache");
    await fetchTarball(pkg, { registry: server.url, cacheDir });
    const [entry] = readdirSync(cacheDir);
    writeFileSync(join(cacheDir, entry!), "damaged");
    const bytes = await fetchTarball(pkg, { registry: server.url, cacheDir });
    expect(Buffer.from(bytes).equals(pkg.tarball)).toBe(true);
  });

  test("bytes that do not match are never written to the cache", async () => {
    const { dir, pkg, server } = await setup();
    const cacheDir = join(dir.path, "cache");
    mkdirSync(cacheDir);
    await fetchTarball({ ...pkg, integrity: sha512Integrity(Buffer.from("x")) }, { registry: server.url, cacheDir }).catch(() => undefined);
    expect(readdirSync(cacheDir)).toEqual([]);
  });
});
