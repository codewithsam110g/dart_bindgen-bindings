import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildLibrary } from "./build.ts";
import { findLibrary, loadRepository } from "./config.ts";
import { CheckFailure } from "./errors.ts";
import { devGenerator, publishedGenerator, type Generator } from "./generator.ts";
import { plan } from "./plan.ts";
import { collectReleaseRecords, createReleases, type Gh } from "./release.ts";
import { execFile } from "node:child_process";
import { assertPublishable, buildPubIndex, readRecords } from "./repository.ts";
import { startStaticServer } from "./serve.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `Usage: pnpm bindings <command>

  validate                         check libraries/index.json and every library.json (no network)
  build <library...|--all>         fetch, generate, check and archive; writes <out>/<name>-<version>.tar.gz and .build.json
      --out <dir>                  default: out
      --dev-generator <tarball>    use a local dart_bindgen (npm pack of its repository); the result is not publishable
                                   (default: the BINDINGS_DEV_GENERATOR environment variable)
      --cache <dir>                default: .cache
      --keep-work                  keep the temporary build directory
  plan [--stdin | <path...>]       print the libraries CI must build for these changed paths
  index --records <dir> --out <dir> --archive-url <template>
                                   write the static dart pub index; {name}, {version} and {file} fill the template
      --allow-unpublishable        local trials only
  publishable <record.json...>     exit 1 unless every record is a publishable build with its archive beside it
  serve --root <dir> [--port <n>] [--host <h>] [--bare-content-type <type>] [--redirect-to <url>]
  release <record.json...>         (CI) publish each build as a GitHub release; never replaces one (needs gh, GH_TOKEN, GITHUB_SHA)
  collect --out <dir>              (CI) download the record of every release into <dir>, for the index
`;

/** The GitHub CLI, run as itself; the environment (GH_TOKEN, GH_REPO) is the caller's. */
const realGh: Gh = (args) =>
  new Promise((resolvePromise) => {
    execFile("gh", args, { maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (stderr) process.stderr.write(stderr);
      const code = error ? (typeof (error as { code?: unknown }).code === "number" ? ((error as { code: number }).code) : 1) : 0;
      resolvePromise({ code, stdout });
    });
  });

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  switch (command) {
    case "validate": {
      const repository = loadRepository(root);
      console.log(`${repository.libraries.length} libraries, ${repository.index.length} index entries: all valid`);
      for (const library of repository.libraries) console.log(`  ${library.name} ${library.packageVersion}  (${library.npm}@${library.version})`);
      return 0;
    }
    case "build": {
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
          out: { type: "string", default: "out" },
          "dev-generator": { type: "string" },
          cache: { type: "string", default: ".cache" },
          "keep-work": { type: "boolean", default: false },
          all: { type: "boolean", default: false },
        },
      });
      const repository = loadRepository(root);
      const libraries = values.all ? repository.libraries : positionals.map((name) => findLibrary(repository, name));
      if (libraries.length === 0) throw new CheckFailure("config", "name a library to build, or pass --all");
      const cacheDir = resolve(values.cache);
      const devTarball = values["dev-generator"] ?? process.env.BINDINGS_DEV_GENERATOR;
      for (const library of libraries) {
        const generator: Generator = devTarball ? await devGenerator(devTarball, cacheDir) : publishedGenerator(root, library.generator.version);
        const result = await buildLibrary(library, {
          repoRoot: root,
          outDir: resolve(values.out),
          generator,
          fetch: { cacheDir: join(cacheDir, "npm") },
          keepWork: values["keep-work"],
          log: (line) => console.error(line),
        });
        const { record } = result;
        console.log(`${record.name} ${record.version}`);
        console.log(`  archive   ${result.archivePath}`);
        console.log(`  sha256    ${record.archive.sha256}`);
        console.log(`  build 1   ${record.builds[0]}`);
        console.log(`  build 2   ${record.builds[1]}`);
        console.log(`  tar sha256 ${record.archive.tarSha256}`);
        console.log(`  publishable ${record.publishable}${record.publishable ? "" : ` (${record.notPublishableBecause.join("; ")})`}`);
      }
      return 0;
    }
    case "plan": {
      const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { stdin: { type: "boolean", default: false } } });
      const changed = values.stdin ? (await readStdin()).split("\n").filter(Boolean) : positionals;
      console.log(JSON.stringify(plan(loadRepository(root), changed)));
      return 0;
    }
    case "index": {
      const { values } = parseArgs({
        args: rest,
        options: {
          records: { type: "string" },
          out: { type: "string" },
          "archive-url": { type: "string" },
          "allow-unpublishable": { type: "boolean", default: false },
        },
      });
      if (!values.records || !values.out || !values["archive-url"]) throw new CheckFailure("config", "index needs --records, --out and --archive-url");
      const files = buildPubIndex(readRecords(resolve(values.records)), {
        archiveUrlTemplate: values["archive-url"],
        allowUnpublishable: values["allow-unpublishable"],
      });
      for (const [path, text] of files) {
        const target = join(resolve(values.out), path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, text);
        console.log(`wrote ${path}`);
      }
      return 0;
    }
    case "publishable": {
      if (rest.length === 0) throw new CheckFailure("publishable", "name at least one record");
      assertPublishable(rest.map((path) => resolve(path)));
      console.log(`${rest.length} record(s) are publishable`);
      return 0;
    }
    case "release": {
      if (rest.length === 0) throw new CheckFailure("publishable", "name at least one record");
      const commit = process.env.GITHUB_SHA;
      if (!commit) throw new CheckFailure("config", "GITHUB_SHA is not set: the release is tagged at the commit that was built");
      const scratch = mkdtempSync(join(tmpdir(), "bindings-release-"));
      try {
        for (const outcome of await createReleases(realGh, rest.map((path) => resolve(path)), { commit, scratch })) console.log(`${outcome.tag}: ${outcome.action}`);
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
      return 0;
    }
    case "collect": {
      const { values } = parseArgs({ args: rest, options: { out: { type: "string" } } });
      if (!values.out) throw new CheckFailure("config", "collect needs --out");
      const tags = await collectReleaseRecords(realGh, resolve(values.out));
      console.log(`${tags.length} release record(s) in ${values.out}`);
      return 0;
    }
    case "serve": {
      const { values } = parseArgs({
        args: rest,
        options: {
          root: { type: "string" },
          port: { type: "string", default: "0" },
          host: { type: "string", default: "127.0.0.1" },
          "bare-content-type": { type: "string" },
          "redirect-to": { type: "string" },
        },
      });
      if (!values.root) throw new CheckFailure("config", "serve needs --root");
      const running = await startStaticServer({
        root: resolve(values.root),
        host: values.host,
        port: Number(values.port),
        ...(values["bare-content-type"] ? { bareContentType: values["bare-content-type"] } : {}),
        ...(values["redirect-to"] ? { redirectTo: values["redirect-to"] } : {}),
        onRequest: (line) => console.log(line),
      });
      console.log(`serving ${resolve(values.root)} at ${running.url}`);
      const stop = (): void => void running.close().then(() => process.exit(0));
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      await new Promise<void>(() => undefined);
      return 0;
    }
    default:
      console.error(USAGE);
      return command === undefined || command === "help" || command === "--help" ? 0 : 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);

