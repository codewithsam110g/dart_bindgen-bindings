import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { BuildRecord } from "./build.ts";
import { CheckFailure } from "./errors.ts";
import { archiveFileName } from "./naming.ts";
import { sha256Hex } from "./npm.ts";
import type { Pubspec } from "./package.ts";

/**
 * The static package repository `dart pub` reads (the "hosted pub repository" format, version 2): for each
 * package a JSON file at `api/packages/<name>` with every version, where its archive is, and the archive's
 * SHA-256. `dart pub` compares each download with that hash and writes it to `pubspec.lock`.
 */
export interface VersionListing {
  version: string;
  archive_url: string;
  archive_sha256: string;
  pubspec: Pubspec;
}

export interface PackageListing {
  name: string;
  latest: VersionListing;
  versions: VersionListing[];
}

function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Reads every `*.build.json` in a directory. */
export function readRecords(directory: string): BuildRecord[] {
  return readdirSync(directory)
    .filter((file) => file.endsWith(".build.json"))
    .sort()
    .map((file) => JSON.parse(readFileSync(join(directory, file), "utf8")) as BuildRecord);
}

export interface IndexOptions {
  /** `{name}`, `{version}` and `{file}` are replaced; the result is the archive's absolute URL. */
  archiveUrlTemplate: string;
  /** Local trials only: list records that are marked not publishable. A release never does. */
  allowUnpublishable?: boolean;
}

function archiveUrl(template: string, record: BuildRecord): string {
  const url = template.replaceAll("{name}", record.name).replaceAll("{version}", record.version).replaceAll("{file}", record.archive.file);
  if (!/^https?:\/\//.test(url)) throw new CheckFailure("config", `the archive URL template must give an absolute http(s) URL, got ${url}`);
  return url;
}

/**
 * The index files for a set of build records, as `api/packages/<name>` paths and their JSON text. Versions are
 * never replaced: two records for one version must have the same archive hash, or the index is refused.
 */
export function buildPubIndex(records: BuildRecord[], options: IndexOptions): Map<string, string> {
  const byName = new Map<string, Map<string, BuildRecord>>();
  for (const record of records) {
    if (!record.publishable && !options.allowUnpublishable) {
      throw new CheckFailure("publishable", `${record.name} ${record.version} is not publishable: ${record.notPublishableBecause.join("; ")}`);
    }
    if (record.archive.file !== archiveFileName(record.name, record.version) || record.pubspec.name !== record.name || record.pubspec.version !== record.version) {
      throw new CheckFailure("config", `the record of ${record.name} ${record.version} disagrees with itself (file name, pubspec name or version)`);
    }
    const versions = byName.get(record.name) ?? new Map<string, BuildRecord>();
    const earlier = versions.get(record.version);
    if (earlier && earlier.archive.sha256 !== record.archive.sha256) {
      throw new CheckFailure("reproducible", `${record.name} ${record.version} has two different archives (${earlier.archive.sha256} and ${record.archive.sha256}); a released version is never replaced`);
    }
    versions.set(record.version, record);
    byName.set(record.name, versions);
  }

  const files = new Map<string, string>();
  for (const name of [...byName.keys()].sort()) {
    const listings: VersionListing[] = [...byName.get(name)!.values()]
      .sort((a, b) => compareVersions(a.version, b.version))
      .map((record) => ({
        version: record.version,
        archive_url: archiveUrl(options.archiveUrlTemplate, record),
        archive_sha256: record.archive.sha256,
        pubspec: record.pubspec,
      }));
    const listing: PackageListing = { name, latest: listings[listings.length - 1]!, versions: listings };
    files.set(`api/packages/${name}`, `${JSON.stringify(listing, null, 2)}\n`);
  }
  return files;
}

/**
 * CI's last guard before a release: every record says it is publishable, and the archive beside it is the file
 * the record describes.
 */
export function assertPublishable(recordPaths: string[]): void {
  const problems: string[] = [];
  for (const path of recordPaths) {
    const record = JSON.parse(readFileSync(path, "utf8")) as BuildRecord;
    if (record.publishable !== true) problems.push(`${path}: not publishable: ${(record.notPublishableBecause ?? ["no reason recorded"]).join("; ")}`);
    if (record.generator?.mode !== "published") problems.push(`${path}: generator mode is ${JSON.stringify(record.generator?.mode)}, not "published"`);
    const archive = join(path, "..", record.archive?.file ?? "");
    if (!existsSync(archive)) problems.push(`${path}: the archive ${record.archive?.file} is not beside it`);
    else if (sha256Hex(readFileSync(archive)) !== record.archive.sha256) problems.push(`${path}: the archive beside it is not the one it describes`);
  }
  if (problems.length > 0) throw new CheckFailure("publishable", problems);
}
