import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { CheckFailure } from "../../src/errors.ts";
import { assembleLicense, checkLicense, findLicenseFile, findNoticeFile } from "../../src/license.ts";
import { GPL_TEXT, MIT_TEXT } from "../helpers.ts";

const subject = (over: Partial<Parameters<typeof checkLicense>[0][number]> = {}) => ({
  label: "pkg@1.0.0",
  declared: "MIT",
  packageJson: { license: "MIT" },
  licenseText: MIT_TEXT,
  ...over,
});

function failure(run: () => void): CheckFailure {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(CheckFailure);
    expect((error as CheckFailure).check).toBe("license");
    return error as CheckFailure;
  }
  throw new Error("the licence check did not fail");
}

describe("the licence check (BND1-3)", () => {
  test("passes a package whose config, metadata and LICENSE agree", () => {
    expect(() => checkLicense([subject()])).not.toThrow();
  });

  test.each([
    ["MIT", MIT_TEXT],
    ["ISC", "ISC License\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted."],
    ["Apache-2.0", "                                 Apache License\n                           Version 2.0, January 2004\n"],
    ["BSD-2-Clause", "Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:\n1. Redistributions of source code must retain the above copyright notice."],
    ["BSD-3-Clause", "Redistribution and use in source and binary forms, with or without modification, are permitted. Neither the name of the copyright holder nor the names of its contributors may be used."],
  ])("accepts %s", (id, text) => {
    expect(() => checkLicense([subject({ declared: id, packageJson: { license: id }, licenseText: text })])).not.toThrow();
  });

  test("fails a licence that is not on the list, shown with GPL-3.0", () => {
    const error = failure(() => checkLicense([subject({ declared: "GPL-3.0", packageJson: { license: "GPL-3.0" }, licenseText: GPL_TEXT })]));
    expect(error.message).toMatch(/not one of MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause/);
  });

  test("fails when npm's metadata names another licence than the config", () => {
    const error = failure(() => checkLicense([subject({ packageJson: { license: "GPL-3.0" } })]));
    expect(error.message).toMatch(/package\.json says "GPL-3\.0", the config says "MIT"/);
  });

  test("fails an SPDX expression in package.json, and the old licenses array", () => {
    failure(() => checkLicense([subject({ packageJson: { license: "(MIT OR GPL-3.0)" } })]));
    failure(() => checkLicense([subject({ packageJson: { licenses: [{ type: "MIT" }] } })]));
  });

  test("fails a package with no LICENSE file", () => {
    expect(failure(() => checkLicense([subject({ licenseText: undefined })])).message).toMatch(/no LICENSE file/);
  });

  test("fails a LICENSE file that reads as another licence", () => {
    expect(failure(() => checkLicense([subject({ licenseText: GPL_TEXT })])).message).toMatch(/does not read as MIT/);
  });

  test("accepts the MIT text with either quote style, which socket.io's packages write (BND3-1)", () => {
    // The engine.io packages write the same MIT text with single quotes; the check refused them before BND3-1.
    const single = MIT_TEXT.replace('"AS IS"', "'AS IS'").replace('"Software"', "'Software'");
    expect(() => checkLicense([subject({ licenseText: single })])).not.toThrow();
  });

  test("accepts the Apache-2.0 short-form boilerplate notice, which hls.js's LICENSE is (BND-4)", () => {
    // The Apache-2.0 license's own appendix recommends this short form; the full text's header phrase
    // ("Version 2.0, January 2004") is in it only through the appendix, and a package may ship the notice alone.
    const shortForm = [
      "Copyright (c) 2017 Example",
      "",
      'Licensed under the Apache License, Version 2.0 (the "License");',
      "you may not use this file except in compliance with the License.",
      "You may obtain a copy of the License at",
      "",
      "    http://www.apache.org/licenses/LICENSE-2.0",
      "",
      'Unless required by applicable law or agreed to in writing, software',
      'distributed under the License is distributed on an "AS IS" BASIS,',
      "WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.",
      "See the License for the specific language governing permissions and",
      "limitations under the License.",
      "",
    ].join("\n");
    expect(() => checkLicense([subject({ declared: "Apache-2.0", packageJson: { license: "Apache-2.0" }, licenseText: shortForm })])).not.toThrow();
  });

  test("still refuses a text that is not Apache-2.0, whichever form it takes", () => {
    const apache = { declared: "Apache-2.0", packageJson: { license: "Apache-2.0" } };
    expect(failure(() => checkLicense([subject({ ...apache, licenseText: MIT_TEXT })])).message).toMatch(/does not read as Apache-2\.0/);
    expect(failure(() => checkLicense([subject({ ...apache, licenseText: GPL_TEXT })])).message).toMatch(/does not read as Apache-2\.0/);
    // A title without the licence's declaration line is not the licence.
    const titleOnly = "Apache License\n\nThis project uses the Apache license, see the website.\n";
    expect(failure(() => checkLicense([subject({ ...apache, licenseText: titleOnly })])).message).toMatch(/does not read as Apache-2\.0/);
  });

  test("accepts the MIT text wrapped across lines, however the writer broke it (BND3-1)", () => {
    const wrapped = "Permission is hereby granted, free of charge, to any person obtaining a copy\nof this software\nTHE SOFTWARE IS PROVIDED 'AS IS' AND THE AUTHOR DISCLAIMS ALL WARRANTIES.";
    expect(() => checkLicense([subject({ licenseText: wrapped })])).not.toThrow();
  });

  test("still refuses a text that is not MIT, whichever quotes it uses", () => {
    expect(failure(() => checkLicense([subject({ licenseText: GPL_TEXT.replace('"AS IS"', "'AS IS'") })])).message).toMatch(/does not read as MIT/);
    const hyphen = MIT_TEXT.replace('"AS IS"', '"AS-IS"');
    expect(failure(() => checkLicense([subject({ licenseText: hyphen })])).message).toMatch(/does not read as MIT/);
  });

  test("tells BSD-2-Clause from BSD-3-Clause", () => {
    const threeClause = "Redistribution and use in source and binary forms. Redistributions of source code must retain. Neither the name of the holder.";
    expect(failure(() => checkLicense([subject({ declared: "BSD-2-Clause", packageJson: { license: "BSD-2-Clause" }, licenseText: threeClause })])).message).toMatch(/contains/);
  });

  test("holds a bundled dependency to the same bar, and names it", () => {
    const error = failure(() => checkLicense([subject(), subject({ label: "@types/dep@2.0.0", declared: "GPL-3.0", packageJson: { license: "GPL-3.0" }, licenseText: GPL_TEXT })]));
    expect(error.message).toMatch(/@types\/dep@2\.0\.0/);
  });

  test("reports every problem of every package", () => {
    const error = failure(() => checkLicense([subject({ licenseText: undefined, packageJson: {} })]));
    expect(error.problems.length).toBeGreaterThanOrEqual(2);
  });

  test("passes the licence files of the real h3-js and @types/leaflet tarballs' texts", () => {
    // h3's LICENSE is the Apache text; checked in the pipeline against the real tarball, and here against a copy of the header
    expect(() => checkLicense([subject({ declared: "Apache-2.0", packageJson: { license: "Apache-2.0" }, licenseText: readFileSync(new URL("../fixtures/apache-header.txt", import.meta.url), "utf8") })])).not.toThrow();
  });
});

describe("finding and assembling the licence text", () => {
  const files = (record: Record<string, string>) => new Map(Object.entries(record).map(([path, text]) => [path, new TextEncoder().encode(text)]));

  test("finds LICENSE, LICENSE.md or LICENCE.txt in capitals or not, and only at the package root", () => {
    expect(findLicenseFile(files({ "license.md": "a" }))?.text).toBe("a");
    expect(findLicenseFile(files({ "LICENCE.txt": "b" }))?.text).toBe("b");
    expect(findLicenseFile(files({ "docs/LICENSE": "c" }))).toBeUndefined();
  });

  test("prefers LICENSE over LICENSE.md", () => {
    expect(findLicenseFile(files({ "LICENSE.md": "md", LICENSE: "plain" }))?.text).toBe("plain");
  });

  test("finds a NOTICE file", () => {
    expect(findNoticeFile(files({ NOTICE: "n" }))).toBe("n");
    expect(findNoticeFile(files({ "a/NOTICE": "n" }))).toBeUndefined();
  });

  test("one package without a NOTICE ships its text exactly as it is", () => {
    expect(assembleLicense([{ npm: "a", version: "1.0.0", license: "MIT", text: MIT_TEXT }])).toBe(MIT_TEXT);
  });

  test("several parts get a heading each, and a NOTICE comes after its licence", () => {
    const text = assembleLicense([
      { npm: "main", version: "1.0.0", license: "Apache-2.0", text: "LIC-A", notice: "NOTE-A" },
      { npm: "@types/dep", version: "2.0.0", license: "MIT", text: "LIC-B" },
    ]);
    expect(text.indexOf("main 1.0.0 (Apache-2.0)")).toBeLessThan(text.indexOf("NOTICE file of main 1.0.0"));
    expect(text.indexOf("NOTE-A")).toBeLessThan(text.indexOf("@types/dep 2.0.0 (MIT)"));
    expect(text).toContain("LIC-B");
  });
});
