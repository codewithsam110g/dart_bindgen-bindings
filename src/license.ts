import { CheckFailure } from "./errors.ts";

/**
 * The licences a bundled typings package may have (D-47). Exact SPDX identifiers: an expression such as
 * `(MIT OR GPL-3.0)` is not on the list, because nobody can tell from the identifier which half applies.
 */
export const ALLOWED_LICENSES = ["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause"] as const;
export type AllowedLicense = (typeof ALLOWED_LICENSES)[number];

export function isAllowedLicense(id: string): id is AllowedLicense {
  return (ALLOWED_LICENSES as readonly string[]).includes(id);
}

/**
 * Phrases every copy of each licence contains. This is a guard against a package whose `package.json` says MIT
 * and whose LICENSE file says something else; it is not legal review. A phrase must not depend on a style the
 * licence itself does not fix: the MIT text is written with `"AS IS"` or `'AS IS'` (socket.io's packages use the
 * single quotes), so the quote style is not part of the signature (BND3-1). The Apache-2.0 text is written in full
 * or as the short-form boilerplate notice its own appendix recommends (hls.js ships the short form), so the
 * signature accepts either form's declaration line (BND-4).
 */
const SIGNATURES: Record<AllowedLicense, { has: RegExp[]; lacks?: RegExp[] }> = {
  MIT: { has: [/permission is hereby granted, free of charge/, /the software is provided ['"]as is['"]/] },
  ISC: { has: [/permission to use, copy, modify, and\/or distribute this software for any purpose/] },
  "Apache-2.0": {
    has: [/apache license/, /version 2\.0, january 2004|licensed under the apache license, version 2\.0/],
  },
  "BSD-2-Clause": {
    has: [/redistribution and use in source and binary forms/, /redistributions of source code must retain/],
    lacks: [/neither the name of/],
  },
  "BSD-3-Clause": {
    has: [/redistribution and use in source and binary forms/, /neither the name of/],
  },
};

function normalise(text: string): string {
  return text.replace(/\s+/g, " ").toLowerCase();
}

/** A package whose typings are bundled: what the config says, what npm's `package.json` says, and its LICENSE. */
export interface LicenseSubject {
  label: string;
  declared: string;
  packageJson: unknown;
  licenseText: string | undefined;
}

/** The part of the check that needs no package: is the declared identifier on the list? */
export function declaredLicenseProblems(label: string, declared: string): string[] {
  return isAllowedLicense(declared)
    ? []
    : [`${label}: licence ${JSON.stringify(declared)} is not one of ${ALLOWED_LICENSES.join(", ")}`];
}

/**
 * BND1-3's licence check. Fails when the declared licence is not allowed, when npm's metadata names another one,
 * or when the LICENSE file is missing or reads as another licence.
 */
export function checkLicense(subjects: LicenseSubject[]): void {
  const problems: string[] = [];
  for (const subject of subjects) {
    const { label, declared, packageJson, licenseText } = subject;
    problems.push(...declaredLicenseProblems(label, declared));
    const field = (packageJson as { license?: unknown } | null)?.license;
    if (typeof field !== "string") {
      problems.push(`${label}: package.json has no "license" string (found ${JSON.stringify(field)})`);
    } else if (field !== declared) {
      problems.push(`${label}: package.json says ${JSON.stringify(field)}, the config says ${JSON.stringify(declared)}`);
    }
    if (licenseText === undefined || licenseText.trim() === "") {
      problems.push(`${label}: the package has no LICENSE file, so there is no licence text to ship`);
    } else if (isAllowedLicense(declared)) {
      const text = normalise(licenseText);
      const signature = SIGNATURES[declared];
      for (const phrase of signature.has) {
        if (!phrase.test(text)) problems.push(`${label}: its LICENSE file does not read as ${declared} (missing ${phrase})`);
      }
      for (const phrase of signature.lacks ?? []) {
        if (phrase.test(text)) problems.push(`${label}: its LICENSE file does not read as ${declared} (contains ${phrase})`);
      }
    }
  }
  if (problems.length > 0) throw new CheckFailure("license", problems);
}

/** The file names that hold a package's licence text, best first (compared in capitals). */
const LICENSE_FILES = ["LICENSE", "LICENSE.MD", "LICENSE.TXT", "LICENCE", "LICENCE.MD", "LICENCE.TXT"];

export function findLicenseFile(files: ReadonlyMap<string, Uint8Array>): { path: string; text: string } | undefined {
  const byUpper = new Map<string, string>();
  for (const path of [...files.keys()].sort()) {
    if (!path.includes("/")) byUpper.set(path.toUpperCase(), path);
  }
  for (const name of LICENSE_FILES) {
    const path = byUpper.get(name);
    if (path !== undefined) return { path, text: new TextDecoder("utf-8").decode(files.get(path)) };
  }
  return undefined;
}

/** Apache-2.0 asks a derived work to carry the NOTICE file's text (section 4d); h3-js has one. */
export function findNoticeFile(files: ReadonlyMap<string, Uint8Array>): string | undefined {
  for (const path of [...files.keys()].sort()) {
    if (!path.includes("/") && /^NOTICE(\.md|\.txt)?$/i.test(path)) return new TextDecoder("utf-8").decode(files.get(path));
  }
  return undefined;
}

export interface LicenseComponent {
  npm: string;
  version: string;
  license: string;
  text: string;
  notice?: string;
}

/**
 * The archive's one LICENSE file. A single package with no NOTICE ships its licence text exactly as the package
 * has it. Anything else (a bundled dependency, a NOTICE file) gets a heading per part, so every text that has to
 * travel with the bindings does, in the one file D-47 allows.
 */
export function assembleLicense(components: LicenseComponent[]): string {
  const first = components[0];
  if (components.length === 1 && first && first.notice === undefined) return first.text;
  const parts: string[] = [];
  for (const component of components) {
    const heading = `${component.npm} ${component.version} (${component.license})`;
    parts.push(`${heading}\n${"=".repeat(heading.length)}\n\n${component.text.trimEnd()}\n`);
    if (component.notice !== undefined) {
      const noticeHeading = `NOTICE file of ${component.npm} ${component.version}`;
      parts.push(`${noticeHeading}\n${"=".repeat(noticeHeading.length)}\n\n${component.notice.trimEnd()}\n`);
    }
  }
  return parts.join("\n");
}
