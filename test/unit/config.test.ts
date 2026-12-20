import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { loadRepository, parseIndex, parseLibrary } from "../../src/config.ts";
import { CheckFailure } from "../../src/errors.ts";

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
    expect(repository.libraries.map((item) => item.name).sort()).toEqual(["bindgen_cesium", "bindgen_chart_js", "bindgen_dayjs", "bindgen_h3_js", "bindgen_marked", "bindgen_phaser", "bindgen_pixi_js", "bindgen_rxjs", "bindgen_tone", "bindgen_types_d3", "bindgen_types_howler", "bindgen_types_leaflet", "bindgen_types_matter_js"]);
    const leaflet = repository.libraries.find((item) => item.name === "bindgen_types_leaflet")!;
    expect(leaflet.packageVersion).toBe("1.9.0"); // @types/leaflet 1.9.23: major.minor, then our revision
    expect(leaflet.linked.map((item) => item.npm)).toEqual(["@types/geojson"]);
  });

  test("every library pins an exact version and a sha512 integrity for each npm package it reads", () => {
    for (const item of loadRepository(root).libraries) {
      for (const ref of [item, ...item.linked, ...item.runtime.scripts]) {
        expect(ref.version).toMatch(/^\d+\.\d+\.\d+$/);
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
