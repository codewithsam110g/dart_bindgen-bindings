import { afterAll, describe, expect, test } from "vitest";
import { checkAnalyze, checkDart2js, checkDart2wasm } from "../../src/dart.ts";
import { CheckFailure, type CheckName } from "../../src/errors.ts";
import { tempDir } from "../helpers.ts";
import { GOOD_LIBRARY, workspaceFor } from "./support.ts";

const made: { cleanup(): void }[] = [];
afterAll(() => { for (const dir of made) dir.cleanup(); });

async function workspace(source: string) {
  const dir = tempDir();
  made.push(dir);
  return workspaceFor(dir.path, { "lib/fixture.dart": source });
}

async function outcome(run: () => Promise<unknown>): Promise<CheckName | "passed" | { other: string }> {
  try {
    await run();
    return "passed";
  } catch (error) {
    return error instanceof CheckFailure ? error.check : { other: String(error) };
  }
}

/** What each of the three Dart checks says about one input. */
async function verdicts(source: string) {
  const w = await workspace(source);
  return { analyze: await outcome(() => checkAnalyze(w)), dart2js: await outcome(() => checkDart2js(w)), dart2wasm: await outcome(() => checkDart2wasm(w)) };
}

describe("the Dart checks (BND1-3): each one fails on an input that the others accept", () => {
  test("a clean library passes all three", async () => {
    expect(await verdicts(GOOD_LIBRARY)).toEqual({ analyze: "passed", dart2js: "passed", dart2wasm: "passed" });
  });

  test("dart analyze alone fails on a warning (an unused import)", async () => {
    expect(await verdicts(`import 'dart:math';\n${GOOD_LIBRARY}`)).toEqual({ analyze: "dart-analyze", dart2js: "passed", dart2wasm: "passed" });
  });

  test("dart analyze fails on an error, and says which", async () => {
    const w = await workspace(`${GOOD_LIBRARY}\nint broken = 'not an int';\n`);
    const error = await checkAnalyze(w).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CheckFailure);
    expect((error as CheckFailure).check).toBe("dart-analyze");
    expect((error as CheckFailure).message).toMatch(/can't be assigned to a variable of type 'int'/);
  });

  test("dart analyze fails on an info alone: the package is held to no issues at all", async () => {
    const w = await workspace(`import 'dart:html';\n${GOOD_LIBRARY}\nvoid use() { window.alert('x'); }\n`);
    const error = await checkAnalyze(w).catch((e: unknown) => e);
    expect((error as CheckFailure).check).toBe("dart-analyze");
    expect((error as CheckFailure).message).toMatch(/info - .*deprecated/i);
  });

  test("dart2js alone fails on an integer JavaScript cannot hold", async () => {
    expect(await verdicts(`${GOOD_LIBRARY}\nconst big = 9007199254740993;\nint useBig() => big;\n`)).toEqual({ analyze: "passed", dart2js: "dart2js", dart2wasm: "passed" });
  });

  test("dart2wasm alone fails on dart:html, which Wasm has no support for", async () => {
    expect(await verdicts(`// ignore_for_file: deprecated_member_use\nimport 'dart:html';\n${GOOD_LIBRARY}\nvoid use() { window.alert('x'); }\n`)).toEqual({ analyze: "passed", dart2js: "passed", dart2wasm: "dart2wasm" });
  });

  test("a JS interop rule that dart analyze leaves out: the compilers catch it in a library that is only imported, never used", async () => {
    const source = `import 'dart:js_interop';\n@JS('X')\nextension type X._(JSObject _) implements JSObject {\n  external List<int> get values;\n}\n`;
    expect(await verdicts(source)).toEqual({ analyze: "passed", dart2js: "dart2js", dart2wasm: "dart2wasm" });
  });

  test("the compile error is in the failure, so a maintainer can act on it", async () => {
    const w = await workspace(`import 'dart:js_interop';\n@JS('X')\nextension type X._(JSObject _) implements JSObject {\n  external List<int> get values;\n}\n`);
    const error = await checkDart2js(w).catch((e: unknown) => e);
    expect((error as CheckFailure).message).toMatch(/External JS interop member contains an invalid type: 'List<int>'/);
  });

  test("the compile program imports every library of the package, nested ones included", async () => {
    const dir = tempDir();
    made.push(dir);
    const w = await workspaceFor(dir.path, { "lib/a.dart": GOOD_LIBRARY, "lib/nested/b.dart": GOOD_LIBRARY.replace("Fixture", "Other") });
    const { allLibrariesProgram } = await import("../../src/dart.ts");
    const program = allLibrariesProgram(w);
    expect(program).toContain("import 'package:fixture_pkg/a.dart' as l0;");
    expect(program).toContain("import 'package:fixture_pkg/nested/b.dart' as l1;");
  });

  test("a broken library that is not the first is found too", async () => {
    const dir = tempDir();
    made.push(dir);
    const w = await workspaceFor(dir.path, { "lib/a.dart": GOOD_LIBRARY, "lib/z_last.dart": `import 'dart:js_interop';\n@JS('X')\nextension type X._(JSObject _) implements JSObject {\n  external List<int> get values;\n}\n` });
    expect(await outcome(() => checkDart2js(w))).toBe("dart2js");
  });
});
