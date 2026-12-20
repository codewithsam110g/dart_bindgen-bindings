/** Every package this repository makes starts with this (D-47). */
export const PACKAGE_PREFIX = "bindgen_";

/**
 * npm's own rule for a package name, including the older names that still have capitals. It is checked
 * before a name is used in a URL or a file path.
 */
const NPM_NAME = /^(?:@[A-Za-z0-9~-][A-Za-z0-9._~-]*\/)?[A-Za-z0-9~-][A-Za-z0-9._~-]*$/;

export function isNpmName(name: string): boolean {
  return name.length <= 214 && NPM_NAME.test(name);
}

/**
 * D-47's naming rule: the npm name in lowercase, with every character that is not a letter or a digit turned
 * into `_`. A scope's leading `@` is dropped first, which is what makes the rule give the decision's own example
 * (`@codemirror/view` is `bindgen_codemirror_view`, not `bindgen__codemirror_view`). Nothing else is collapsed or
 * trimmed, so `a-b`, `a.b` and `a_b` all give `bindgen_a_b`; the index refuses that clash.
 */
export function bindingsName(npmName: string): string {
  if (!isNpmName(npmName)) throw new Error(`not a valid npm package name: ${JSON.stringify(npmName)}`);
  const bare = npmName.startsWith("@") ? npmName.slice(1) : npmName;
  return PACKAGE_PREFIX + bare.toLowerCase().replace(/[^a-z0-9]/g, "_");
}

/** The package version D-47 gives: the library's major and minor, and our revision counter as the patch. */
export function bindingsVersion(npmVersion: string, revision: number): string {
  const match = /^(\d+)\.(\d+)\.\d+$/.exec(npmVersion);
  if (!match) throw new Error(`not an exact npm version: ${JSON.stringify(npmVersion)}`);
  return `${match[1]}.${match[2]}.${revision}`;
}

/** The file name of an archive, and so the name of the release asset. */
export function archiveFileName(name: string, version: string): string {
  return `${name}-${version}.tar.gz`;
}

/** The file name of the record kept beside an archive. */
export function recordFileName(name: string, version: string): string {
  return `${name}-${version}.build.json`;
}
