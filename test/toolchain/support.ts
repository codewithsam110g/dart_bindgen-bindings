import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareWorkspace, type Workspace } from "../../src/dart.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The environment for Dart tools in tests: a pub cache inside the repository (git-ignored), shared between runs. */
export function toolchainEnv(): NodeJS.ProcessEnv {
  const cache = join(root, ".cache", "pub");
  mkdirSync(cache, { recursive: true });
  return { ...process.env, PUB_CACHE: cache };
}

export const GOOD_LIBRARY = `import 'dart:js_interop';

@JS('Fixture')
extension type Fixture._(JSObject _$Fixture) implements JSObject {
  external Fixture();
  external int get size;
}
`;

/** Dart files for a package named `fixture_pkg`, as an archive would hold them. */
export function fixtureFiles(libraries: Record<string, string> = { "lib/fixture.dart": GOOD_LIBRARY }): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  files.set("pubspec.yaml", Buffer.from(['name: fixture_pkg', 'version: 1.0.0', 'publish_to: none', 'environment:', '  sdk: ">=3.4.0 <4.0.0"', 'dependencies:', '  web: "^1.1.0"', ''].join("\n")));
  for (const [path, text] of Object.entries(libraries)) files.set(path, Buffer.from(text));
  return files;
}

export async function workspaceFor(directory: string, libraries?: Record<string, string>): Promise<Workspace> {
  return prepareWorkspace(fixtureFiles(libraries), "fixture_pkg", directory, toolchainEnv());
}
