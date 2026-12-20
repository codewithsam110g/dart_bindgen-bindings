import type { Repository } from "./config.ts";

/** A change to any of these changes how every library is built, so every library is rebuilt. */
const TOOLCHAIN = [/^src\//, /^package\.json$/, /^pnpm-lock\.yaml$/, /^\.node-version$/, /^\.dart-version$/, /^\.github\/workflows\//, /^tsconfig\.json$/];

/**
 * Which libraries a set of changed files makes CI build: a changed config or runtime test rebuilds that
 * library, and a changed build tool rebuilds all of them. Documents and tests rebuild nothing.
 */
export function plan(repository: Repository, changedPaths: string[]): string[] {
  const names = new Set<string>();
  for (const path of changedPaths.map((item) => item.replaceAll("\\", "/"))) {
    if (TOOLCHAIN.some((pattern) => pattern.test(path))) return repository.libraries.map((library) => library.name).sort();
    const match = /^libraries\/([^/]+)\//.exec(path);
    if (match && repository.libraries.some((library) => library.name === match[1])) names.add(match[1]!);
  }
  return [...names].sort();
}
