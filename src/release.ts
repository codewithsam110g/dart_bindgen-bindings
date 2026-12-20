import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BuildRecord } from "./build.ts";
import { CheckFailure } from "./errors.ts";
import { sha256Hex } from "./npm.ts";
import { assertPublishable } from "./repository.ts";

/** Runs the GitHub CLI. `code` is its exit status; a test replaces this with a fake. */
export type Gh = (args: string[]) => Promise<{ code: number; stdout: string }>;

/** The release tag, and so the download URL, of one package version. */
export function releaseTag(name: string, version: string): string {
  return `${name}-v${version}`;
}

export interface ReleaseOutcome {
  tag: string;
  action: "created" | "already released, identical";
}

/**
 * Publishes each build as a GitHub release holding its archive and record, and never replaces one (D-52):
 *
 * - a record that is not a publishable build stops everything before anything is created;
 * - a tag that already exists must hold exactly this archive (same SHA-256), and is then left alone. A different
 *   archive under an existing tag fails: a released version is bumped, not overwritten;
 * - a new release is made as a draft, filled with its files, and only then published, so no one sees it half made
 *   (and, with the repository's "immutable releases" setting on, it cannot change afterwards).
 */
export async function createReleases(gh: Gh, recordPaths: string[], options: { commit: string; scratch: string }): Promise<ReleaseOutcome[]> {
  assertPublishable(recordPaths);
  const outcomes: ReleaseOutcome[] = [];
  for (const recordPath of recordPaths) {
    const record = JSON.parse(readFileSync(recordPath, "utf8")) as BuildRecord;
    const tag = releaseTag(record.name, record.version);
    const archive = join(dirname(recordPath), record.archive.file);

    const existing = await gh(["release", "view", tag]);
    if (existing.code === 0) {
      const target = join(options.scratch, tag);
      mkdirSync(target, { recursive: true });
      const download = await gh(["release", "download", tag, "--pattern", record.archive.file, "--dir", target]);
      const downloaded = join(target, record.archive.file);
      if (download.code !== 0 || !existsSync(downloaded)) {
        throw new CheckFailure("reproducible", `${tag} exists but its archive ${record.archive.file} could not be downloaded to compare`);
      }
      const hash = sha256Hex(readFileSync(downloaded));
      if (hash !== record.archive.sha256) {
        throw new CheckFailure(
          "reproducible",
          `${tag} already has a different archive (${hash}, this build made ${record.archive.sha256}). A released version is never replaced: raise the revision in the library's config.`,
        );
      }
      outcomes.push({ tag, action: "already released, identical" });
      continue;
    }

    const create = await gh([
      "release", "create", tag, archive, recordPath,
      "--draft", "--target", options.commit,
      "--title", `${record.name} ${record.version}`,
      "--notes", `Dart bindings for ${record.npm.npm} ${record.npm.version}. Archive SHA-256: ${record.archive.sha256}`,
    ]);
    if (create.code !== 0) throw new Error(`gh release create ${tag} failed`);
    const publish = await gh(["release", "edit", tag, "--draft=false"]);
    if (publish.code !== 0) throw new Error(`gh release edit ${tag} --draft=false failed`);
    outcomes.push({ tag, action: "created" });
  }
  return outcomes;
}

/**
 * Downloads the record of every release into one directory, for the index job. The index is a pure function of
 * these records, so anyone can rebuild it from the releases alone.
 */
export async function collectReleaseRecords(gh: Gh, directory: string): Promise<string[]> {
  mkdirSync(directory, { recursive: true });
  const listing = await gh(["release", "list", "--limit", "1000", "--json", "tagName", "--jq", ".[].tagName"]);
  if (listing.code !== 0) throw new Error("gh release list failed");
  const tags = listing.stdout.split("\n").map((line) => line.trim()).filter(Boolean).sort();
  for (const tag of tags) {
    const download = await gh(["release", "download", tag, "--pattern", "*.build.json", "--dir", directory, "--clobber"]);
    if (download.code !== 0) throw new Error(`could not download the record of ${tag}`);
  }
  return tags;
}
