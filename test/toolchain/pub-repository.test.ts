import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { createArchive, type Archive } from "../../src/archive.ts";
import type { BuildRecord } from "../../src/build.ts";
import { run } from "../../src/dart.ts";
import { buildPubIndex } from "../../src/repository.ts";
import { startStaticServer, type RunningServer } from "../../src/serve.ts";
import { tempDir } from "../helpers.ts";

/**
 * D-47 and D-52: `dart pub` installs a package from a static index, takes the archive from another host or port,
 * checks its SHA-256, writes the hash to the lock file, and refuses an archive that does not match. What it
 * does and does not refuse is pinned here as observed with the Dart SDK the repository pins (.dart-version).
 */
const work = tempDir();
const NAME = "bindgen_fixture";
const servers: RunningServer[] = [];
afterAll(async () => {
  for (const server of servers) await server.close().catch(() => undefined);
  work.cleanup();
});

const LIBRARY = `import 'dart:js_interop';

@JS('Fixture')
extension type Fixture._(JSObject _$Fixture) implements JSObject {
  external Fixture();
  external int get size;
}
`;

function makeArchive(comment = ""): Archive {
  return createArchive(
    new Map<string, Uint8Array>([
      ["pubspec.yaml", Buffer.from(`name: ${NAME}\nversion: 1.0.0\npublish_to: none\nenvironment:\n  sdk: ">=3.4.0 <4.0.0"\ndependencies:\n  web: "^1.1.0"\n`)],
      ["LICENSE", Buffer.from("MIT\n")], ["README.md", Buffer.from("# fixture\n")], ["CHANGELOG.md", Buffer.from("# Changelog\n")],
      ["lib/fixture.dart", Buffer.from(LIBRARY + comment)],
    ]),
  );
}

function recordOf(archive: Archive): BuildRecord {
  return {
    schema: 1, name: NAME, version: "1.0.0", npm: { npm: "fixture", version: "1.0.0", integrity: "sha512-x" }, linked: [],
    archive: { file: `${NAME}-1.0.0.tar.gz`, sha256: archive.sha256, size: archive.gz.length, tarSha256: archive.tarSha256 },
    builds: [archive.sha256, archive.sha256], generator: { mode: "published", version: "2.0.0", reportedVersion: "2.0.0" },
    publishable: true, notPublishableBecause: [], checks: {}, toolchain: { node: "", dart: "", web: "" },
    pubspec: { name: NAME, description: "fixture", version: "1.0.0", repository: "https://example.invalid", publish_to: "none", environment: { sdk: ">=3.4.0 <4.0.0" }, dependencies: { web: "^1.1.0" } },
  };
}

interface Repo {
  archives: RunningServer;
  index: RunningServer;
  /** The index URL a consumer names: `localhost`, where the archives are at `127.0.0.1` on another port. */
  url: string;
  requests: { archive: string[]; index: string[] };
}

let counter = 0;
/** Two servers: one for the index, one for the archive it points to. `tamper` flips a byte of the served archive. */
async function serveRepository(archive: Archive, options: { tamper?: boolean; indexPort?: number } = {}): Promise<Repo> {
  const base = join(work.path, `repo-${counter++}`);
  const archivesDir = join(base, "archives");
  const indexDir = join(base, "index");
  mkdirSync(archivesDir, { recursive: true });
  const bytes = Buffer.from(archive.gz);
  if (options.tamper) bytes[bytes.length - 20]! ^= 0xff;
  writeFileSync(join(archivesDir, `${NAME}-1.0.0.tar.gz`), bytes);
  const requests = { archive: [] as string[], index: [] as string[] };
  const archives = await startStaticServer({ root: archivesDir, onRequest: (line) => requests.archive.push(line) });
  for (const [path, text] of buildPubIndex([recordOf(archive)], { archiveUrlTemplate: `${archives.url}/{file}` })) {
    mkdirSync(join(indexDir, path, ".."), { recursive: true });
    writeFileSync(join(indexDir, path), text);
  }
  const index = await startStaticServer({ root: indexDir, ...(options.indexPort ? { port: options.indexPort } : {}), onRequest: (line) => requests.index.push(line) });
  servers.push(archives, index);
  return { archives, index, url: index.url.replace("127.0.0.1", "localhost"), requests };
}

/** A consumer package with its own empty pub cache, so a download and its hash check really happen. */
function consumer(name: string) {
  const dir = join(work.path, `app-${name}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "pubspec.yaml"), `name: consumer\nenvironment:\n  sdk: ">=3.4.0 <4.0.0"\n`);
  const cache = join(dir, "pub-cache");
  return { dir, cache, env: { ...process.env, PUB_CACHE: cache }, lock: () => readFileSync(join(dir, "pubspec.lock"), "utf8") };
}

const add = (app: ReturnType<typeof consumer>, url: string) => run("dart", ["pub", "add", `${NAME}:{"hosted":"${url}"}`], { cwd: app.dir, env: app.env });

describe("the static package repository (BND1-4)", () => {
  const good = makeArchive();

  test("the index and the archives are on different servers: a different port and a different host name", async () => {
    const repo = await serveRepository(good);
    expect(new URL(repo.url).port).not.toBe(new URL(repo.archives.url).port);
    expect(new URL(repo.url).hostname).toBe("localhost");
    expect(new URL(repo.archives.url).hostname).toBe("127.0.0.1");
  });

  test("dart pub add installs the package; the archive came from the archive server; the lock file records the SHA-256", async () => {
    const repo = await serveRepository(good);
    const app = consumer("install");
    const added = await add(app, repo.url);
    expect(added.code, added.output).toBe(0);
    expect(added.output).toContain(`+ ${NAME} 1.0.0`);
    expect(repo.requests.index.some((line) => line.includes(`/api/packages/${NAME} -> 200`))).toBe(true);
    expect(repo.requests.archive.some((line) => line.includes(`${NAME}-1.0.0.tar.gz -> 200`))).toBe(true);
    expect(repo.requests.index.some((line) => line.includes(".tar.gz"))).toBe(false); // the index server never serves an archive
    expect(app.lock()).toContain(`sha256: "${good.sha256}"`);
    expect(app.lock()).toContain(`url: "${repo.url}"`);
  });

  test("dart pub get checks the archive again on a fresh download, and the lock file keeps the same hash", async () => {
    const repo = await serveRepository(good);
    const app = consumer("reget");
    await add(app, repo.url);
    rmSync(app.cache, { recursive: true, force: true });
    const again = await run("dart", ["pub", "get", "--enforce-lockfile"], { cwd: app.dir, env: app.env });
    expect(again.code, again.output).toBe(0);
    expect(app.lock()).toContain(`sha256: "${good.sha256}"`);
  });

  test("the installed package is usable: a program that imports it compiles with dart2js", async () => {
    const repo = await serveRepository(good);
    const app = consumer("compile");
    await add(app, repo.url);
    writeFileSync(join(app.dir, "main.dart"), `import 'package:${NAME}/fixture.dart';\nvoid main() { print(Fixture); }\n`);
    const compiled = await run("dart", ["compile", "js", "-o", join(app.dir, "main.js"), join(app.dir, "main.dart")], { cwd: app.dir, env: app.env });
    expect(compiled.code, compiled.output).toBe(0);
  });

  test("an archive that does not match the hash in the index is refused, and nothing is installed", async () => {
    const repo = await serveRepository(good, { tamper: true });
    const app = consumer("tampered");
    const added = await add(app, repo.url);
    expect(added.code).not.toBe(0);
    expect(added.output).toMatch(/Downloaded archive for bindgen_fixture-1\.0\.0 had wrong content-hash/);
    expect(() => app.lock()).toThrow(); // no lock file: nothing was resolved
  });

  test("a changed archive is refused by the lock file, when the install is run with --enforce-lockfile", async () => {
    const first = await serveRepository(good);
    const app = consumer("locked");
    await add(app, first.url);
    // The archive is replaced and the index rewritten to agree with it, at the same address.
    const port = Number(new URL(first.url).port);
    await first.index.close();
    await serveRepository(makeArchive("// changed\n"), { indexPort: port });
    rmSync(app.cache, { recursive: true, force: true });
    const enforced = await run("dart", ["pub", "get", "--enforce-lockfile"], { cwd: app.dir, env: app.env });
    expect(enforced.code).not.toBe(0);
    expect(enforced.output).toMatch(/existing content-hash from pubspec\.lock doesn't match contents for/);
    expect(app.lock()).toContain(`sha256: "${good.sha256}"`); // and the lock file was left as it was
  });

  test("a plain dart pub get does not refuse it: it warns and writes the new hash into the lock file", async () => {
    // This pins what pub does today, so that the documentation never promises more than that.
    const first = await serveRepository(good);
    const app = consumer("locked-plain");
    await add(app, first.url);
    const port = Number(new URL(first.url).port);
    await first.index.close();
    const changed = makeArchive("// changed\n");
    await serveRepository(changed, { indexPort: port });
    rmSync(app.cache, { recursive: true, force: true });
    const plain = await run("dart", ["pub", "get"], { cwd: app.dir, env: app.env });
    expect(plain.code, plain.output).toBe(0);
    expect(plain.output).toMatch(/existing content-hash from pubspec\.lock doesn't match contents for/);
    expect(app.lock()).toContain(`sha256: "${changed.sha256}"`);
  });

  test("an archive behind a redirect to yet another host, as a release download is, installs too", async () => {
    const real = await serveRepository(good);
    const redirector = await startStaticServer({ root: join(work.path, "unused"), redirectTo: real.archives.url });
    servers.push(redirector);
    const dir = join(work.path, "index-redirect");
    for (const [path, text] of buildPubIndex([recordOf(good)], { archiveUrlTemplate: `${redirector.url}/{file}` })) {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const index = await startStaticServer({ root: dir });
    servers.push(index);
    const app = consumer("redirect");
    const added = await add(app, index.url.replace("127.0.0.1", "localhost"));
    expect(added.code, added.output).toBe(0);
    expect(app.lock()).toContain(`sha256: "${good.sha256}"`);
    expect(real.requests.archive.some((line) => line.includes(".tar.gz -> 200"))).toBe(true);
  });
});
