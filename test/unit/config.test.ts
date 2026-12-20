import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { loadRepository, parseIndex, parseLibrary } from "../../src/config.ts";
import { CheckFailure } from "../../src/errors.ts";
import { isExactVersion } from "../../src/naming.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const H3 = readFileSync(join(root, "libraries/bindgen_h3_js/library.json"), "utf8");
const INTEGRITY = JSON.parse(H3).integrity as string;

function library(change: (config: Record<string, any>) => void): string {
  const config = JSON.parse(H3);
  change(config);
  return JSON.stringify(config);
}

function problemsOf(text: string): string[] {
  try {
    parseLibrary(text, "library.json", "/x");
  } catch (error) {
    if (error instanceof CheckFailure) {
      expect(error.check).toBe("config");
      return error.problems;
    }
    throw error;
  }
  return [];
}

describe("the real configs", () => {
  test("the repository's index and every library config are valid", () => {
    const repository = loadRepository(root);
    expect(repository.libraries.map((item) => item.name).sort()).toEqual(["bindgen_cesium", "bindgen_chart_js", "bindgen_codemirror_view", "bindgen_dayjs", "bindgen_h3_js", "bindgen_hls_js", "bindgen_konva", "bindgen_marked", "bindgen_monaco_editor", "bindgen_ol", "bindgen_pdfjs_dist", "bindgen_phaser", "bindgen_pixi_js", "bindgen_rxjs", "bindgen_socket_io_client", "bindgen_tone", "bindgen_types_d3", "bindgen_types_howler", "bindgen_types_jquery", "bindgen_types_leaflet", "bindgen_types_matter_js", "bindgen_types_three"]);
    const leaflet = repository.libraries.find((item) => item.name === "bindgen_types_leaflet")!;
    expect(leaflet.packageVersion).toBe("1.9.0"); // @types/leaflet 1.9.23: major.minor, then our revision
    expect(leaflet.linked.map((item) => item.npm)).toEqual(["@types/geojson"]);
  });

  test("every library pins an exact version and a sha512 integrity for each npm package it reads", () => {
    for (const item of loadRepository(root).libraries) {
      for (const ref of [item, ...item.linked, ...item.runtime.scripts]) {
        expect(isExactVersion(ref.version), `${ref.npm}@${ref.version}`).toBe(true);
        expect(ref.integrity).toMatch(/^sha512-/);
      }
    }
  });
});

describe("a library config", () => {
  test("is read as written", () => {
    const parsed = parseLibrary(H3, "library.json", "/x");
    expect(parsed.name).toBe("bindgen_h3_js");
    expect(parsed.generator).toEqual({ version: "2.0.0", jsRoot: "h3" });
  });

  test.each([
    ["a field it does not know (a typo such as jsroot)", (c: any) => { c.generator.jsroot = "h3"; }, /generator\.jsroot: unknown field/],
    ["a version range", (c: any) => { c.version = "^4.5.0"; }, /not an exact version/],
    ["a short integrity hash", (c: any) => { c.integrity = "sha512-abc"; }, /sha512 integrity/],
    ["an sha1 integrity hash", (c: any) => { c.integrity = "sha1-" + "A".repeat(27) + "="; }, /sha512 integrity/],
    ["a licence that is not allowed", (c: any) => { c.license = "GPL-3.0"; }, /not one of MIT, ISC, Apache-2.0/],
    ["a licence written as an expression", (c: any) => { c.license = "(MIT OR GPL-3.0)"; }, /not one of/],
    ["no entry", (c: any) => { c.entries = []; }, /entries: must be a non-empty array/],
    ["an entry that leaves the package", (c: any) => { c.entries = ["../x.d.ts"]; }, /relative path inside the package/],
    ["an entry that is not typings", (c: any) => { c.entries = ["dist/h3.js"]; }, /must end in \.d\.ts/],
    ["no linked list", (c: any) => { delete c.linked; }, /linked: must be an array/],
    ["no runtime script", (c: any) => { c.runtime.scripts = []; }, /runtime\.scripts: must be a non-empty array/],
    ["a runtime library on another release line", (c: any) => { c.runtime.scripts[0].version = "4.4.0"; }, /not on the same major\.minor/],
    ["a negative revision", (c: any) => { c.revision = -1; }, /revision: must be a whole number/],
    ["a fractional revision", (c: any) => { c.revision = 1.5; }, /revision: must be a whole number/],
    ["a js root that is not a name", (c: any) => { c.generator.jsRoot = "a b"; }, /not a JavaScript global name/],
    ["a changelog that does not reach this version", (c: any) => { c.revision = 1; }, /newest entry is 4\.5\.0, but this build's version is 4\.5\.1/],
    ["a multi-line changelog note", (c: any) => { c.changelog[0].note = "a\nb"; }, /must be one line/],
    ["the main package linked to itself", (c: any) => { c.linked = [{ npm: "h3-js", version: "4.5.0", integrity: INTEGRITY, license: "Apache-2.0" }]; }, /lists the main package/],
  ])("refuses %s", (_label, change, expected) => {
    const problems = problemsOf(library(change));
    expect(problems.join("\n")).toMatch(expected);
  });

  test("reports every problem at once, not only the first", () => {
    const problems = problemsOf(library((c) => { c.version = "x"; c.integrity = "y"; c.revision = -1; }));
    expect(problems.length).toBeGreaterThanOrEqual(3);
  });

  test("refuses text that is not JSON", () => {
    expect(problemsOf("{")[0]).toMatch(/not valid JSON/);
  });
});

describe("exact prerelease versions (BND3-2)", () => {
  test("a linked package may pin an exact prerelease", () => {
    const parsed = parseLibrary(library((c) => {
      c.linked = [{ npm: "geotiff", version: "3.1.0-beta.0", integrity: INTEGRITY, license: "MIT" }];
    }), "library.json", "/x");
    expect(parsed.linked[0]!.version).toBe("3.1.0-beta.0");
  });

  test("the library itself, its runtime build and the generator may pin an exact prerelease", () => {
    const parsed = parseLibrary(library((c) => {
      c.version = "4.5.0-beta.1";
      c.runtime.scripts[0].version = "4.5.0-beta.1";
      c.generator.version = "2.0.0-dev.1";
      c.changelog[0].version = "4.5.0"; // the package version is the library's major.minor and our revision
    }), "library.json", "/x");
    expect(parsed.version).toBe("4.5.0-beta.1");
    expect(parsed.packageVersion).toBe("4.5.0");
  });

  test.each([
    ["a caret range of a prerelease", (c: any) => { c.linked = [{ npm: "geotiff", version: "^3.1.0-beta.0", integrity: INTEGRITY, license: "MIT" }]; }, /not an exact version/],
    ["a range of prereleases", (c: any) => { c.version = ">=4.5.0-beta.0"; }, /not an exact version/],
    ["build metadata", (c: any) => { c.version = "4.5.0+build.1"; }, /not an exact version/],
    ["a two-number version", (c: any) => { c.version = "4.5"; }, /not an exact version/],
    ["a tag", (c: any) => { c.version = "latest"; }, /not an exact version/],
  ])("refuses %s, which is not one exact version", (_label, change, expected) => {
    expect(problemsOf(library(change)).join("\n")).toMatch(expected);
  });
});

describe("the generator block's flags (BND4-1)", () => {
  test("rootIsDefault is read as written and travels with the other flags", () => {
    const parsed = parseLibrary(library((c) => { c.generator.rootIsDefault = true; }), "library.json", "/x");
    expect(parsed.generator).toEqual({ version: "2.0.0", jsRoot: "h3", rootIsDefault: true });
  });

  test("rootIsDefault needs no jsRoot: a module's `export as namespace` can be the root (D-58)", () => {
    const parsed = parseLibrary(library((c) => { delete c.generator.jsRoot; c.generator.rootIsDefault = true; }), "library.json", "/x");
    expect(parsed.generator).toEqual({ version: "2.0.0", rootIsDefault: true });
  });

  test.each([
    ["a misspelt rootIsDefault", (c: any) => { c.generator.rootIsdefault = true; }, /generator\.rootIsdefault: unknown field/],
    ["the CLI flag's own spelling as a field name", (c: any) => { c.generator["root-is-default"] = true; }, /generator\["root-is-default"\]: unknown field|generator\.root-is-default: unknown field/],
    ["a rootIsDefault that is not a boolean", (c: any) => { c.generator.rootIsDefault = "yes"; }, /rootIsDefault: must be a boolean/],
    ["a rootIsDefault of 1", (c: any) => { c.generator.rootIsDefault = 1; }, /rootIsDefault: must be a boolean/],
  ])("refuses %s", (_label, change, expected) => {
    expect(problemsOf(library(change)).join("\n")).toMatch(expected);
  });
});

describe("the runtime script's loading path (BND3-3)", () => {
  const moduleScript = (over: Record<string, unknown> = {}) => ({
    npm: "fixture", version: "1.0.0", integrity: INTEGRITY, file: "index.js", load: "module", ...over,
  });

  test("a module script carries its global, and an AMD script its directory and modules", () => {
    const parsed = parseLibrary(library((c) => {
      c.runtime.scripts = [
        moduleScript({ global: "NsLib" }),
        { npm: "fixture-amd", version: "1.0.0", integrity: INTEGRITY, file: "min/vs/loader.js", load: "amd", dir: "min/vs", modules: ["vs/editor/editor.main"] },
      ];
    }), "library.json", "/x");
    expect(parsed.runtime.scripts[0]).toMatchObject({ load: "module", global: "NsLib" });
    expect(parsed.runtime.scripts[1]).toMatchObject({ load: "amd", dir: "min/vs", modules: ["vs/editor/editor.main"] });
  });

  test("without a load field a script is a classic script, as before BND3-3", () => {
    const parsed = parseLibrary(library((c) => {
      c.runtime.scripts = [{ npm: "h3-js", version: "4.5.0", integrity: INTEGRITY, file: "dist/h3-js.umd.js" }];
    }), "library.json", "/x");
    expect(parsed.runtime.scripts[0]!.load).toBe("classic");
  });

  test("a dependency's own release line does not have to match the typings', but the library's does", () => {
    // @codemirror/view 6.44 runs with @codemirror/state 6.7: a runtime dependency is pinned by its integrity,
    // not by the library's release line. The library's own runtime build still has to match.
    const parsed = parseLibrary(library((c) => {
      c.runtime.scripts = [
        { npm: "h3-js", version: "4.5.0", integrity: INTEGRITY, file: "dist/h3-js.umd.js" },
        moduleScript({ npm: "@codemirror/state", version: "6.7.6" }),
      ];
    }), "library.json", "/x");
    expect(parsed.runtime.scripts).toHaveLength(2);
    expect(problemsOf(library((c) => {
      c.version = "6.44.3";
      c.changelog[0].version = "6.44.0";
      c.runtime.scripts = [moduleScript({ npm: "@codemirror/state", version: "6.7.6" })];
    })).join("\n")).not.toMatch(/major\.minor/);
    expect(problemsOf(library((c) => {
      c.runtime.scripts = [{ npm: "h3-js", version: "5.0.0", integrity: INTEGRITY, file: "dist/h3-js.umd.js" }];
    })).join("\n")).toMatch(/not on the same major\.minor/);
  });

  test.each([
    ["a load that is not one of the three", (c: any) => { c.runtime.scripts[0].load = "esm"; }, /is not one of classic, module, amd/],
    ["a global on a classic script", (c: any) => { c.runtime.scripts[0].global = "X"; }, /only used with load module/],
    ["a global that is not a name", (c: any) => { c.runtime.scripts[0].load = "module"; c.runtime.scripts[0].global = "a b"; }, /not a JavaScript global name/],
    ["a directory on a module script", (c: any) => { c.runtime.scripts[0].load = "module"; c.runtime.scripts[0].dir = "min/vs"; }, /only used with load amd/],
    ["modules on a module script", (c: any) => { c.runtime.scripts[0].load = "module"; c.runtime.scripts[0].modules = ["a/b"]; }, /only used with load amd/],
    ["an AMD script without modules", (c: any) => { c.runtime.scripts[0].load = "amd"; c.runtime.scripts[0].dir = "min/vs"; c.runtime.scripts[0].file = "min/vs/loader.js"; }, /is required with load amd/],
    ["an AMD module IDs that do not share one paths key", (c: any) => { c.runtime.scripts[0].load = "amd"; c.runtime.scripts[0].dir = "min/vs"; c.runtime.scripts[0].file = "min/vs/loader.js"; c.runtime.scripts[0].modules = ["vs/editor/editor.main", "other/tool"]; }, /share one first segment/],
    ["a loader outside the served directory", (c: any) => { c.runtime.scripts[0].load = "amd"; c.runtime.scripts[0].dir = "min/vs"; c.runtime.scripts[0].file = "loader.js"; c.runtime.scripts[0].modules = ["vs/editor/editor.main"]; }, /is not inside the served directory/],
    ["a directory that leaves the package", (c: any) => { c.runtime.scripts[0].load = "amd"; c.runtime.scripts[0].dir = "../vs"; c.runtime.scripts[0].file = "../vs/loader.js"; c.runtime.scripts[0].modules = ["vs/editor/editor.main"]; }, /must be a relative path inside the package/],
  ])("refuses %s", (_label, change, expected) => {
    expect(problemsOf(library(change)).join("\n")).toMatch(expected);
  });
});

describe("the index", () => {
  const entry = (npm: string, name: string) => ({ npm, name });
  const index = (...libraries: object[]) => JSON.stringify({ libraries });

  test("maps each npm package to its bindgen_ name", () => {
    expect(parseIndex(index(entry("@types/leaflet", "bindgen_types_leaflet"), entry("h3-js", "bindgen_h3_js")), "index.json")).toHaveLength(2);
  });

  test("refuses the same npm package twice", () => {
    expect(() => parseIndex(index(entry("h3-js", "bindgen_h3_js"), entry("h3-js", "bindgen_h3_js")), "i")).toThrow(/h3-js is listed twice/);
  });

  test("refuses two npm packages that map to one name", () => {
    expect(() => parseIndex(index(entry("a-b", "bindgen_a_b"), entry("a.b", "bindgen_a_b")), "i")).toThrow(/both map to bindgen_a_b/);
  });

  test("refuses a name the rule does not give", () => {
    expect(() => parseIndex(index(entry("h3-js", "bindgen_h3")), "i")).toThrow(/is not what D-47's rule gives for h3-js: bindgen_h3_js/);
  });

  test("refuses an index that is not sorted, so two pull requests do not both edit one line", () => {
    expect(() => parseIndex(index(entry("h3-js", "bindgen_h3_js"), entry("a-lib", "bindgen_a_lib")), "i")).toThrow(/sorted by npm name/);
  });

  test("an object keyed by npm name would hide a duplicate, so the format is an array and an object is refused", () => {
    expect(() => parseIndex(JSON.stringify({ libraries: { "h3-js": "bindgen_h3_js" } }), "i")).toThrow(/must be an array/);
  });
});

describe("the repository's files against its index", () => {
  const made: string[] = [];
  afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });

  function copy(): string {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), "bindings-repo-"));
    made.push(dir);
    cpSync(join(root, "libraries"), join(dir, "libraries"), { recursive: true });
    return dir;
  }

  test("a config directory that is not in the index is refused", () => {
    const dir = copy();
    mkdirSync(join(dir, "libraries/bindgen_extra"));
    expect(() => loadRepository(dir)).toThrow(/bindgen_extra\/ is not in libraries\/index\.json/);
  });

  test("an index entry without a config is refused", () => {
    const dir = copy();
    rmSync(join(dir, "libraries/bindgen_h3_js"), { recursive: true });
    expect(() => loadRepository(dir)).toThrow(/bindgen_h3_js\/library\.json does not exist/);
  });

  test("a config that names another package than the index puts there is refused", () => {
    const dir = copy();
    const path = join(dir, "libraries/bindgen_h3_js/library.json");
    writeFileSync(path, readFileSync(path, "utf8").replace('"npm": "h3-js",\n  "version": "4.5.0",\n  "integrity"', '"npm": "h3-jsx",\n  "version": "4.5.0",\n  "integrity"'));
    expect(() => loadRepository(dir)).toThrow(/names h3-jsx, but libraries\/index\.json puts h3-js here/);
  });

  test("a runtime test with a missing file is refused", () => {
    const dir = copy();
    rmSync(join(dir, "libraries/bindgen_h3_js/runtime/oracle.js"));
    expect(() => loadRepository(dir)).toThrow(/runtime\/oracle\.js .* is missing or empty/);
  });
});
