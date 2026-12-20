import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const cli = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], { cwd: root, encoding: "utf8" });

describe("the command line", () => {
  test("validate lists every library", () => {
    const result = cli("validate");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("13 libraries, 13 index entries: all valid");
    expect(result.stdout).toContain("bindgen_h3_js 4.5.0  (h3-js@4.5.0)");
  });

  test("plan prints the libraries a set of changed paths selects, as JSON", () => {
    expect(JSON.parse(cli("plan", "libraries/bindgen_h3_js/library.json").stdout)).toEqual(["bindgen_h3_js"]);
    expect(JSON.parse(cli("plan", "README.md").stdout)).toEqual([]);
  });

  test("build without a library, or with an unknown one, fails with a message", () => {
    expect(cli("build").stderr).toMatch(/name a library to build, or pass --all/);
    expect(cli("build", "bindgen_nope").stderr).toMatch(/no library "bindgen_nope" in libraries\/index\.json/);
    expect(cli("build", "bindgen_h3_js").stderr).toMatch(/dart_bindgen 2\.0\.0 is not installed/); // CI mode, before 2.0.0 is published
  });

  test("an unknown command prints the usage and exits with 2", () => {
    const result = cli("frobnicate");
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Usage: pnpm bindings");
  });

  test("publishable fails for a record of a local build", () => {
    expect(cli("publishable").stderr).toMatch(/name at least one record/);
  });

});
