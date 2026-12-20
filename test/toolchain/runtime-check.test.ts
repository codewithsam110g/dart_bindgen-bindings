import { afterAll, describe, expect, test } from "vitest";
import { CheckFailure } from "../../src/errors.ts";
import { checkRuntime, findChrome, pageHtml, parseDump, type RuntimeTest } from "../../src/runtime.ts";
import { tempDir } from "../helpers.ts";
import { GOOD_LIBRARY, workspaceFor } from "./support.ts";

const made: { cleanup(): void }[] = [];
afterAll(() => { for (const dir of made) dir.cleanup(); });

const GOOD: RuntimeTest = {
  program: "import 'package:fixture_pkg/fixture.dart';\nvoid main() {\n  final f = Fixture();\n  print(f.size);\n  print(f.size * 2);\n}\n",
  oracle: "var f = new Fixture();\nemit(f.size);\nemit(f.size * 2);\n",
  expected: "3\n6\n",
  scripts: [{ name: "fixture/lib.js", data: Buffer.from("globalThis.Fixture = function () { this.size = 3; };\n") }],
};

async function run(test: Partial<RuntimeTest>, options: Parameters<typeof checkRuntime>[2] = {}, library = GOOD_LIBRARY) {
  const dir = tempDir();
  made.push(dir);
  const workspace = await workspaceFor(dir.path, { "lib/fixture.dart": library });
  return checkRuntime(workspace, { ...GOOD, ...test }, options);
}

async function failure(promise: Promise<unknown>): Promise<CheckFailure> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CheckFailure);
    expect((error as CheckFailure).check).toBe("runtime");
    return error as CheckFailure;
  }
  throw new Error("the runtime check did not fail");
}

describe("the runtime check (BND1-3): the Dart program runs in headless Chrome against the real library", () => {
  test("Chrome is available here", () => {
    expect(findChrome(), "set CHROME_BIN").toBeTruthy();
  });

  test("passes when the Dart program, the oracle and the committed answers agree line for line", async () => {
    const page = await run({});
    expect(page.dart).toEqual(["3", "6"]);
    expect(page.oracle).toEqual(["3", "6"]);
    expect(page.errors).toEqual([]);
  });

  test("fails when the Dart program prints something else than the committed answers", async () => {
    const error = await failure(run({ expected: "3\n7\n" }));
    expect(error.message).toMatch(/the Dart program line 2: got "6", expected "7"/);
  });

  test("fails when the plain-JavaScript oracle disagrees with the committed answers, which catches a stale expected.txt", async () => {
    const error = await failure(run({ oracle: "emit(3);\nemit(99);\n" }));
    expect(error.message).toMatch(/the JavaScript oracle line 2: got "99", expected "6"/);
    expect(error.message).not.toMatch(/the Dart program/);
  });

  test("fails when the program prints fewer lines than expected", async () => {
    const error = await failure(run({ expected: "3\n6\n9\n" }));
    expect(error.message).toMatch(/printed 2 lines, expected 3/);
  });

  test("fails when the real library is not what the bindings expect: the Dart program reads a missing member", async () => {
    const error = await failure(run({ scripts: [{ name: "fixture/lib.js", data: Buffer.from("globalThis.Fixture = function () { this.size = 'three'; };\n") }] }));
    expect(error.message).toMatch(/line 1/);
  });

  test("fails when the real library does not load: its script throws", async () => {
    const error = await failure(run({ scripts: [{ name: "fixture/lib.js", data: Buffer.from("throw new Error('boom');\n") }] }));
    expect(error.message).toMatch(/page error: .*boom/);
  });

  test("fails when the library is absent: neither program can find the global", async () => {
    const error = await failure(run({ scripts: [{ name: "fixture/lib.js", data: Buffer.from("// defines nothing\n") }] }));
    expect(error.message).toMatch(/page error/);
  });

  test("fails when the runtime program does not compile", async () => {
    const error = await failure(run({ program: "void main() { undefinedFunction(); }\n" }));
    expect(error.message).toMatch(/did not compile with dart2js/);
  });

  test("fails, and does not skip, when there is no Chrome", async () => {
    const error = await failure(run({}, { chrome: null }));
    expect(error.message).toMatch(/no Chrome found/);
  });

  test("the page runs the library, then the oracle, then the program, and puts its result in one JSON element that --dump-dom prints", () => {
    const html = pageHtml(["/*LIB*/"], "/*ORACLE*/", "/*PROGRAM*/ var s = '</script>';");
    expect(html.indexOf("/*LIB*/")).toBeLessThan(html.indexOf("/*ORACLE*/"));
    expect(html.indexOf("/*ORACLE*/")).toBeLessThan(html.indexOf("/*PROGRAM*/"));
    expect(html).toContain("var s = '<\\/script>';"); // a closing tag inside a script cannot end the element early
    expect(parseDump('<html><script type="application/json" id="result">{"dart":["a"],"oracle":[],"errors":[]}</script></html>')?.dart).toEqual(["a"]);
    expect(parseDump("<html></html>")).toBeUndefined();
  });
});
