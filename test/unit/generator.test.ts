import { describe, expect, test } from "vitest";
import { generatorArguments, generatorCommandLine } from "../../src/generator.ts";

/** The one command the build runs, and the line its package's README shows (BND4-1: the flags travel with it). */
describe("the generator's command line", () => {
  test("carries --js-root and --root-is-default as the config asks", () => {
    expect(generatorArguments({ inputs: ["node_modules/fixture-lib/index.d.ts"], jsRoot: "Hls", rootIsDefault: true }, "out")).toEqual([
      "-d",
      "node_modules/fixture-lib/index.d.ts",
      "-o",
      "out",
      "--target",
      "js_interop",
      "--js-root",
      "Hls",
      "--root-is-default",
    ]);
  });

  test("without the flags the command is exactly what it was before BND4-1", () => {
    expect(generatorArguments({ inputs: ["node_modules/fixture-lib/index.d.ts"] }, "out")).toEqual([
      "-d",
      "node_modules/fixture-lib/index.d.ts",
      "-o",
      "out",
      "--target",
      "js_interop",
    ]);
  });

  test("the README's line is the same command in a form a person can run", () => {
    expect(generatorCommandLine({ inputs: ["node_modules/fixture-lib/index.d.ts"], jsRoot: "Hls", rootIsDefault: true })).toBe(
      "dart_bindgen -d node_modules/fixture-lib/index.d.ts -o lib --target js_interop --js-root Hls --root-is-default",
    );
  });
});
