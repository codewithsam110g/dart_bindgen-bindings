import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { BuildRecord } from "../../src/build.ts";
import { loadRepository } from "../../src/config.ts";
import { CheckFailure } from "../../src/errors.ts";
import { plan } from "../../src/plan.ts";
import { pubspecFor } from "../../src/package.ts";
import { assertPublishable, buildPubIndex, readRecords } from "../../src/repository.ts";
import { createReleases, collectReleaseRecords, releaseTag, type Gh } from "../../src/release.ts";
import { startStaticServer } from "../../src/serve.ts";
import { sha256Hex } from "../../src/npm.ts";
import { tempDir } from "../helpers.ts";

const repository = loadRepository(new URL("../..", import.meta.url).pathname);
const dirs: { cleanup(): void }[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) dir.cleanup(); });
const temp = () => { const dir = tempDir(); dirs.push(dir); return dir.path; };

function record(name: string, version: string, over: Partial<BuildRecord> = {}, sha = "a".repeat(64)): BuildRecord {
  const library = repository.libraries.find((item) => item.name === name)!;
  return {
    schema: 1, name, version,
    npm: { npm: library.npm, version: library.version, integrity: library.integrity }, linked: [],
    archive: { file: `${name}-${version}.tar.gz`, sha256: sha, size: 1, tarSha256: "b".repeat(64) },
    builds: [sha, sha], generator: { mode: "published", version: "2.0.0", reportedVersion: "2.0.0" },
    publishable: true, notPublishableBecause: [], checks: {}, toolchain: { node: "v24", dart: "3.13.5", web: "1.1.2" },
    pubspec: { ...pubspecFor({ ...library, packageVersion: version }) },
    ...over,
  } as BuildRecord;
}

describe("the package repository index (BND1-4)", () => {
  const template = "http://127.0.0.1:9999/{name}/{version}/{file}";

  test("writes api/packages/<name> with every version, its archive URL and SHA-256, and the pubspec", () => {
    const files = buildPubIndex([record("bindgen_h3_js", "4.5.0", {}, "1".repeat(64)), record("bindgen_h3_js", "4.5.1", {}, "2".repeat(64))], { archiveUrlTemplate: template });
    expect([...files.keys()]).toEqual(["api/packages/bindgen_h3_js"]);
    const listing = JSON.parse(files.get("api/packages/bindgen_h3_js")!);
    expect(listing.name).toBe("bindgen_h3_js");
    expect(listing.versions.map((item: { version: string }) => item.version)).toEqual(["4.5.0", "4.5.1"]);
    expect(listing.latest.version).toBe("4.5.1");
    expect(listing.latest.archive_sha256).toBe("2".repeat(64));
    expect(listing.latest.archive_url).toBe("http://127.0.0.1:9999/bindgen_h3_js/4.5.1/bindgen_h3_js-4.5.1.tar.gz");
    expect(listing.latest.pubspec).toMatchObject({ name: "bindgen_h3_js", version: "4.5.1", dependencies: { web: "^1.1.0" } });
  });

  test("sorts versions by number, not as text (4.5.10 comes after 4.5.9)", () => {
    const files = buildPubIndex(["4.5.10", "4.5.9", "4.5.2"].map((version) => record("bindgen_h3_js", version)), { archiveUrlTemplate: template });
    expect(JSON.parse(files.get("api/packages/bindgen_h3_js")!).versions.map((item: { version: string }) => item.version)).toEqual(["4.5.2", "4.5.9", "4.5.10"]);
  });

  test("one file per package, in name order, and the same output for the same records in any order", () => {
    const records = [record("bindgen_types_leaflet", "1.9.0"), record("bindgen_h3_js", "4.5.0")];
    const forward = buildPubIndex(records, { archiveUrlTemplate: template });
    const backward = buildPubIndex([...records].reverse(), { archiveUrlTemplate: template });
    expect([...forward.keys()]).toEqual(["api/packages/bindgen_h3_js", "api/packages/bindgen_types_leaflet"]);
    expect([...forward]).toEqual([...backward]);
  });

  test("refuses two different archives for one version: a released version is never replaced", () => {
    expect(() => buildPubIndex([record("bindgen_h3_js", "4.5.0", {}, "1".repeat(64)), record("bindgen_h3_js", "4.5.0", {}, "2".repeat(64))], { archiveUrlTemplate: template })).toThrow(/never replaced/);
  });

  test("lists the same archive twice as one version", () => {
    const files = buildPubIndex([record("bindgen_h3_js", "4.5.0"), record("bindgen_h3_js", "4.5.0")], { archiveUrlTemplate: template });
    expect(JSON.parse(files.get("api/packages/bindgen_h3_js")!).versions).toHaveLength(1);
  });

  test("refuses a record that is not publishable, unless a local trial asks for it", () => {
    const dev = record("bindgen_h3_js", "4.5.0", { publishable: false, notPublishableBecause: ["built with a local generator (D-52)"] });
    expect(() => buildPubIndex([dev], { archiveUrlTemplate: template })).toThrow(/not publishable: built with a local generator/);
    expect(buildPubIndex([dev], { archiveUrlTemplate: template, allowUnpublishable: true }).size).toBe(1);
  });

  test("refuses a record that disagrees with itself", () => {
    const bad = record("bindgen_h3_js", "4.5.0");
    bad.pubspec = { ...bad.pubspec, version: "9.9.9" };
    expect(() => buildPubIndex([bad], { archiveUrlTemplate: template })).toThrow(/disagrees with itself/);
  });

  test("refuses an archive URL template that is not an absolute http(s) URL", () => {
    expect(() => buildPubIndex([record("bindgen_h3_js", "4.5.0")], { archiveUrlTemplate: "{file}" })).toThrow(/absolute http\(s\) URL/);
  });

  test("reads the records a build leaves", () => {
    const dir = temp();
    writeFileSync(join(dir, "a.build.json"), JSON.stringify(record("bindgen_h3_js", "4.5.0")));
    writeFileSync(join(dir, "ignore.txt"), "x");
    expect(readRecords(dir).map((item) => item.name)).toEqual(["bindgen_h3_js"]);
  });
});

describe("refusing a build that is not publishable (BND1-5)", () => {
  function written(dir: string, over: Partial<BuildRecord>, archiveBytes = "archive"): string {
    const bytes = Buffer.from(archiveBytes);
    const rec = record("bindgen_h3_js", "4.5.0", over, sha256Hex(bytes));
    writeFileSync(join(dir, rec.archive.file), bytes);
    const path = join(dir, "bindgen_h3_js-4.5.0.build.json");
    writeFileSync(path, JSON.stringify(rec));
    return path;
  }

  test("passes a published, publishable build with its archive beside it", () => {
    expect(() => assertPublishable([written(temp(), {})])).not.toThrow();
  });

  test("fails a build made with a local generator, which names why", () => {
    const path = written(temp(), { publishable: false, notPublishableBecause: ["built with a local generator (D-52)"], generator: { mode: "dev", version: "2.0.0", reportedVersion: "1.1.1" } });
    expect(() => assertPublishable([path])).toThrow(/not publishable: built with a local generator/);
    try { assertPublishable([path]); } catch (error) { expect((error as CheckFailure).check).toBe("publishable"); }
  });

  test("fails a record that says publishable but names a dev generator", () => {
    expect(() => assertPublishable([written(temp(), { generator: { mode: "dev", version: "2.0.0", reportedVersion: "1.1.1" } })])).toThrow(/generator mode is "dev"/);
  });

  test("fails when the archive beside the record is not the one it describes", () => {
    const dir = temp();
    const path = written(dir, {});
    writeFileSync(join(dir, "bindgen_h3_js-4.5.0.tar.gz"), "another file");
    expect(() => assertPublishable([path])).toThrow(/not the one it describes/);
  });

  test("fails when the archive is missing", () => {
    const dir = temp();
    const path = written(dir, {});
    rmSync(join(dir, "bindgen_h3_js-4.5.0.tar.gz"));
    expect(() => assertPublishable([path])).toThrow(/is not beside it/);
  });
});

describe("releases are never replaced (BND1-5, D-52)", () => {
  /** A fake `gh`: knows which tags exist and what archive each holds, and writes down what it was asked to do. */
  function fakeGh(existing: Record<string, string> = {}) {
    const calls: string[][] = [];
    const gh: Gh = async (args) => {
      calls.push(args);
      const [, command, tag] = args;
      if (args[0] === "release" && command === "view") return { code: tag! in existing ? 0 : 1, stdout: "" };
      if (args[0] === "release" && command === "download") {
        const dir = args[args.indexOf("--dir") + 1]!;
        const pattern = args[args.indexOf("--pattern") + 1]!;
        if (pattern === "*.build.json") return { code: 0, stdout: "" };
        writeFileSync(join(dir, pattern), existing[tag!]!);
        return { code: 0, stdout: "" };
      }
      return { code: 0, stdout: "" };
    };
    return { gh, calls };
  }
  const written = (dir: string, content = "archive") => {
    const bytes = Buffer.from(content);
    const rec = record("bindgen_h3_js", "4.5.0", {}, sha256Hex(bytes));
    writeFileSync(join(dir, rec.archive.file), bytes);
    const path = join(dir, "bindgen_h3_js-4.5.0.build.json");
    writeFileSync(path, JSON.stringify(rec));
    return path;
  };

  test("creates a draft release with both files at the built commit, then publishes it", async () => {
    const dir = temp();
    const { gh, calls } = fakeGh();
    const outcomes = await createReleases(gh, [written(dir)], { commit: "c0ffee", scratch: temp() });
    expect(outcomes).toEqual([{ tag: "bindgen_h3_js-v4.5.0", action: "created" }]);
    const create = calls.find((args) => args[1] === "create")!;
    expect(create).toContain("--draft");
    expect(create[create.indexOf("--target") + 1]).toBe("c0ffee");
    expect(create.filter((arg) => arg.endsWith(".tar.gz") || arg.endsWith(".build.json"))).toHaveLength(2);
    expect(calls.map((args) => args.slice(0, 2).join(" "))).toEqual(["release view", "release create", "release edit"]);
    expect(calls.at(-1)).toContain("--draft=false");
  });

  test("an existing release with the identical archive is left alone, so a re-run changes nothing", async () => {
    const dir = temp();
    const { gh, calls } = fakeGh({ "bindgen_h3_js-v4.5.0": "archive" });
    const outcomes = await createReleases(gh, [written(dir)], { commit: "c0ffee", scratch: temp() });
    expect(outcomes[0]!.action).toBe("already released, identical");
    expect(calls.some((args) => args[1] === "create" || args[1] === "edit" || args.includes("--clobber"))).toBe(false);
  });

  test("an existing release with a different archive fails the run, and nothing is touched", async () => {
    const dir = temp();
    const { gh, calls } = fakeGh({ "bindgen_h3_js-v4.5.0": "an older, different archive" });
    const error = await createReleases(gh, [written(dir)], { commit: "c0ffee", scratch: temp() }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CheckFailure);
    expect((error as CheckFailure).message).toMatch(/already has a different archive .* never replaced: raise the revision/);
    expect(calls.some((args) => args[1] === "create" || args[1] === "edit" || args[1] === "delete" || args.includes("--clobber"))).toBe(false);
  });

  test("a build that is not publishable stops before gh is called at all", async () => {
    const dir = temp();
    const path = written(dir);
    const rec = JSON.parse(readFileSync(path, "utf8")) as BuildRecord;
    writeFileSync(path, JSON.stringify({ ...rec, publishable: false, notPublishableBecause: ["built with a local generator (D-52)"] }));
    const { gh, calls } = fakeGh();
    await expect(createReleases(gh, [path], { commit: "c0ffee", scratch: temp() })).rejects.toThrow(/not publishable/);
    expect(calls).toEqual([]);
  });

  test("the tag names the package and version", () => {
    expect(releaseTag("bindgen_h3_js", "4.5.0")).toBe("bindgen_h3_js-v4.5.0");
  });

  test("collects the record of every release", async () => {
    const calls: string[][] = [];
    const gh: Gh = async (args) => {
      calls.push(args);
      return args[1] === "list" ? { code: 0, stdout: "b-v1.0.0\na-v2.0.0\n" } : { code: 0, stdout: "" };
    };
    expect(await collectReleaseRecords(gh, join(temp(), "records"))).toEqual(["a-v2.0.0", "b-v1.0.0"]);
    expect(calls.filter((args) => args[1] === "download").map((args) => args[2])).toEqual(["a-v2.0.0", "b-v1.0.0"]);
  });
});

describe("which libraries CI builds", () => {
  test("a changed config or runtime test selects that library", () => {
    expect(plan(repository, ["libraries/bindgen_h3_js/library.json"])).toEqual(["bindgen_h3_js"]);
    expect(plan(repository, ["libraries/bindgen_types_leaflet/runtime/main.dart", "libraries/bindgen_h3_js/runtime/oracle.js"])).toEqual(["bindgen_h3_js", "bindgen_types_leaflet"]);
  });

  test.each(["src/build.ts", "package.json", "pnpm-lock.yaml", ".node-version", ".dart-version", ".github/workflows/bindings.yml", "tsconfig.json"])("a change to the build tool (%s) selects every library", (path) => {
    expect(plan(repository, [path])).toEqual(["bindgen_cesium", "bindgen_chart_js", "bindgen_codemirror_view", "bindgen_dayjs", "bindgen_h3_js", "bindgen_hls_js", "bindgen_konva", "bindgen_marked", "bindgen_monaco_editor", "bindgen_ol", "bindgen_pdfjs_dist", "bindgen_phaser", "bindgen_pixi_js", "bindgen_rxjs", "bindgen_socket_io_client", "bindgen_tone", "bindgen_types_d3", "bindgen_types_howler", "bindgen_types_jquery", "bindgen_types_leaflet", "bindgen_types_matter_js", "bindgen_types_three"]);
  });

  test("documents, tests and the index file select nothing", () => {
    expect(plan(repository, ["README.md", "docs/design.md", "test/unit/x.test.ts", "libraries/index.json"])).toEqual([]);
  });

  test("a directory that is not a library selects nothing", () => {
    expect(plan(repository, ["libraries/bindgen_gone/library.json"])).toEqual([]);
  });
});

describe("the static server", () => {
  async function serve(options: Parameters<typeof startStaticServer>[0]) {
    const server = await startStaticServer(options);
    dirs.push({ cleanup: () => void server.close() });
    return server;
  }

  test("serves a file, a missing file is 404, a directory is 404, and POST is 405", async () => {
    const root = temp();
    mkdirSync(join(root, "api"));
    writeFileSync(join(root, "api", "pkg"), "{}");
    writeFileSync(join(root, "a.tar.gz"), "x");
    const { url } = await serve({ root });
    const ok = await fetch(`${url}/api/pkg`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/octet-stream"); // the worst case a static host might give
    expect((await fetch(`${url}/a.tar.gz`)).headers.get("content-type")).toBe("application/gzip");
    expect((await fetch(`${url}/nope`)).status).toBe(404);
    expect((await fetch(`${url}/api`)).status).toBe(404);
    expect((await fetch(`${url}/a.tar.gz`, { method: "POST" })).status).toBe(405);
  });

  test("never serves a file outside its root, however the path is written", async () => {
    const parent = temp();
    const root = join(parent, "root");
    mkdirSync(root);
    writeFileSync(join(parent, "secret.txt"), "secret");
    const { url } = await serve({ root });
    for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/a/../../secret.txt"]) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).not.toBe(200);
    }
  });

  test("answers with a redirect when told to, as a release download does", async () => {
    const { url } = await serve({ root: temp(), redirectTo: "http://127.0.0.1:1/elsewhere" });
    const response = await fetch(`${url}/x.tar.gz`, { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://127.0.0.1:1/elsewhere/x.tar.gz");
  });

  test("gives a chosen content type to a file with no extension", async () => {
    const root = temp();
    writeFileSync(join(root, "pkg"), "{}");
    const { url } = await serve({ root, bareContentType: "application/vnd.pub.v2+json" });
    expect((await fetch(`${url}/pkg`)).headers.get("content-type")).toBe("application/vnd.pub.v2+json");
  });
});

