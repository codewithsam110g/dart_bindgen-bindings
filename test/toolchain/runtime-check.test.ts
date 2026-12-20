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
  scripts: [{ name: "fixture/lib.js", load: "classic", data: Buffer.from("globalThis.Fixture = function () { this.size = 3; };\n") }],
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
    const error = await failure(run({ scripts: [{ name: "fixture/lib.js", load: "classic", data: Buffer.from("globalThis.Fixture = function () { this.size = 'three'; };\n") }] }));
    expect(error.message).toMatch(/line 1/);
  });

  test("fails when the real library does not load: its script throws", async () => {
    const error = await failure(run({ scripts: [{ name: "fixture/lib.js", load: "classic", data: Buffer.from("throw new Error('boom');\n") }] }));
    expect(error.message).toMatch(/page error: .*boom/);
  });

  test("fails when the library is absent: neither program can find the global", async () => {
    const error = await failure(run({ scripts: [{ name: "fixture/lib.js", load: "classic", data: Buffer.from("// defines nothing\n") }] }));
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
    const html = pageHtml([{ kind: "classic", source: "/*LIB*/" }], {}, "/*ORACLE*/", "/*PROGRAM*/ var s = '</script>';");
    expect(html.indexOf("/*LIB*/")).toBeLessThan(html.indexOf("/*ORACLE*/"));
    expect(html.indexOf("/*ORACLE*/")).toBeLessThan(html.indexOf("/*PROGRAM*/"));
    expect(html).toContain("var s = '<\\/script>';"); // a closing tag inside a script cannot end the element early
    expect(parseDump('<html><script type="application/json" id="result">{"dart":["a"],"oracle":[],"errors":[]}</script></html>')?.dart).toEqual(["a"]);
    expect(parseDump("<html></html>")).toBeUndefined();
  });
});

// BND3-3: the module and AMD loading paths, each with a test that fails on a broken input.
const NS_LIBRARY = `import 'dart:js_interop';

@JS("NsLib.Fixture")
extension type Fixture._(JSObject _$Fixture) implements JSObject {
  external Fixture();
  external int get size;
}
`;

const NS_PROGRAM = "import 'package:fixture_pkg/fixture.dart';\nvoid main() {\n  final f = Fixture();\n  print(f.size);\n  print(f.size * 2);\n}\n";
const NS_ORACLE = "var f = new NsLib.Fixture();\nemit(f.size);\nemit(f.size * 2);\n";

const MODULE_FIXTURE = "export const Fixture = function () { this.size = 3; };\nexport const marker = true;\n";

describe("the runtime check (BND3-3): ES module and AMD builds load from the page's server", () => {
  test("a module build loads, its namespace becomes the global, and the programs run after it", async () => {
    const page = await run(
      {
        program: NS_PROGRAM,
        oracle: NS_ORACLE,
        scripts: [{ name: "fixture/lib.js", load: "module", npm: "fixture", servePath: "fixture/lib.js", data: Buffer.from(MODULE_FIXTURE), global: "NsLib" }],
      },
      {},
      NS_LIBRARY,
    );
    expect(page.dart).toEqual(["3", "6"]);
    expect(page.oracle).toEqual(["3", "6"]);
    expect(page.errors).toEqual([]);
  });

  test("one global can be built from several modules, merged in order", async () => {
    const page = await run(
      {
        program: "import 'package:fixture_pkg/fixture.dart';\nvoid main() {\n  final f = Fixture();\n  print(f.size);\n  print(marker);\n}\n",
        oracle: "var f = new NsLib.Fixture();\nemit(f.size);\nemit(NsLib.marker);\n",
        expected: "3\ntrue\n",
        scripts: [
          { name: "fixture/lib.js", load: "module", npm: "fixture", servePath: "fixture/lib.js", data: Buffer.from("export const Fixture = function () { this.size = 3; };\n"), global: "NsLib" },
          { name: "dep/extra.js", load: "module", npm: "dep", servePath: "dep/extra.js", data: Buffer.from("export const marker = true;\n"), global: "NsLib" },
        ],
      },
      {},
      `import 'dart:js_interop';

@JS("NsLib.Fixture")
extension type Fixture._(JSObject _$Fixture) implements JSObject {
  external Fixture();
  external int get size;
}

@JS("NsLib.marker")
external bool get marker;
`,
    );
    expect(page.dart).toEqual(["3", "true"]);
    expect(page.oracle).toEqual(["3", "true"]);
  });

  test("a bare specifier resolves through the import map to the module that serves its package", async () => {
    const page = await run(
      {
        program: NS_PROGRAM,
        oracle: NS_ORACLE,
        scripts: [
          { name: "fixture/lib.js", load: "module", npm: "fixture", servePath: "fixture/lib.js", data: Buffer.from('import { value } from "dep";\nglobalThis.NsLib = { Fixture: function () { this.size = value; } };\n'), global: undefined },
          { name: "dep/index.js", load: "module", npm: "dep", servePath: "dep/index.js", data: Buffer.from("export const value = 3;\n") },
        ],
      },
      {},
      NS_LIBRARY,
    );
    expect(page.dart).toEqual(["3", "6"]);
  });

  test("fails when a module file has a syntax error", async () => {
    const error = await failure(
      run({
        program: NS_PROGRAM,
        oracle: NS_ORACLE,
        scripts: [{ name: "fixture/lib.js", load: "module", npm: "fixture", servePath: "fixture/lib.js", data: Buffer.from("export const = ;\n"), global: "NsLib" }],
      }, {}, NS_LIBRARY),
    );
    expect(error.message).toMatch(/could not load \/fixture\/lib\.js/);
  });

  test("fails when a module throws while it loads", async () => {
    const error = await failure(
      run({
        program: NS_PROGRAM,
        oracle: NS_ORACLE,
        scripts: [{ name: "fixture/lib.js", load: "module", npm: "fixture", servePath: "fixture/lib.js", data: Buffer.from("throw new Error('module boom');\nexport const x = 1;\n"), global: "NsLib" }],
      }, {}, NS_LIBRARY),
    );
    expect(error.message).toMatch(/module boom/);
  });

  test("fails when the module does not provide the global the bindings use", async () => {
    const error = await failure(
      run({
        program: NS_PROGRAM,
        oracle: NS_ORACLE,
        scripts: [{ name: "fixture/lib.js", load: "module", npm: "fixture", servePath: "fixture/lib.js", data: Buffer.from("export const other = 1;\n") }],
      }, {}, NS_LIBRARY),
    );
    expect(error.message).toMatch(/page error/);
  });

  test("fails when the import map has no entry for a bare specifier the module imports", async () => {
    const error = await failure(
      run({
        program: NS_PROGRAM,
        oracle: NS_ORACLE,
        scripts: [{ name: "fixture/lib.js", load: "module", npm: "fixture", servePath: "fixture/lib.js", data: Buffer.from('import { value } from "dep";\nglobalThis.NsLib = { Fixture: function () { this.size = value; } };\n') }],
      }, {}, NS_LIBRARY),
    );
    expect(error.message).toMatch(/could not load \/fixture\/lib\.js/);
  });
});

// A minimal AMD loader for the fixtures: define/require with the one require.config paths entry the page sets.
const AMD_LOADER = `(function () {
  var registry = {};
  var baseUrl = "";
  globalThis.define = function (id, deps, factory) {
    if (typeof deps === "function") { factory = deps; deps = []; }
    registry[id] = { deps: deps || [], factory: factory };
  };
  function urlFor(id) {
    var slash = id.indexOf("/");
    return baseUrl + "/" + (slash === -1 ? id : id.slice(slash + 1)) + ".js";
  }
  function instantiate(id, resolve, reject) {
    var entry = registry[id];
    if (!entry) {
      var script = document.createElement("script");
      script.src = urlFor(id);
      script.onload = function () {
        if (registry[id]) instantiate(id, resolve, reject);
        else reject(new Error("the module did not define " + id));
      };
      script.onerror = function () { reject(new Error("could not load " + script.src)); };
      document.body.appendChild(script);
      return;
    }
    Promise.all(entry.deps.map(function (dep) { return new Promise(function (res, rej) { instantiate(dep, res, rej); }); }))
      .then(function () { resolve(entry.factory ? entry.factory() : undefined); }, reject);
  }
  var require = function (deps, callback, errback) {
    Promise.all(deps.map(function (dep) { return new Promise(function (res, rej) { instantiate(dep, res, rej); }); }))
      .then(function (mods) { if (callback) callback.apply(null, mods); }, errback || function (error) { throw error; });
  };
  require.config = function (cfg) {
    var paths = (cfg && cfg.paths) || {};
    for (var key in paths) baseUrl = paths[key];
  };
  globalThis.require = require;
})();
`;

const AMD_MODULE = 'define("vs/editor/editor.main", [], function () {\n  globalThis.Fixture = function () { this.size = 3; };\n  return { marker: true };\n});\n';

function amdTest(scripts: RuntimeTest["scripts"], options: Parameters<typeof checkRuntime>[2] = {}) {
  return run({ scripts }, options);
}

describe("the runtime check (BND3-3): AMD builds load with the package's own loader", () => {
  test("the loader loads, the modules load through it, and the programs run after", async () => {
    const page = await amdTest([
      {
        name: "fixture amd",
        load: "amd",
        npm: "fixture",
        loader: "amd/loader.js",
        dir: "amd",
        modules: ["vs/editor/editor.main"],
        files: new Map([
          ["amd/loader.js", Buffer.from(AMD_LOADER)],
          ["amd/editor/editor.main.js", Buffer.from(AMD_MODULE)],
        ]),
      },
    ]);
    expect(page.dart).toEqual(["3", "6"]);
    expect(page.oracle).toEqual(["3", "6"]);
    expect(page.errors).toEqual([]);
  });

  test("fails when the AMD module file is not in the served directory", async () => {
    const error = await failure(
      amdTest([
        {
          name: "fixture amd",
          load: "amd",
          npm: "fixture",
          loader: "amd/loader.js",
          dir: "amd",
          modules: ["vs/editor/editor.main"],
          files: new Map([["amd/loader.js", Buffer.from(AMD_LOADER)]]),
        },
      ]),
    );
    expect(error.message).toMatch(/could not load .*editor\/editor\.main\.js/);
  });

  test("fails when the AMD module loads but defines nothing", async () => {
    const error = await failure(
      amdTest([
        {
          name: "fixture amd",
          load: "amd",
          npm: "fixture",
          loader: "amd/loader.js",
          dir: "amd",
          modules: ["vs/editor/editor.main"],
          files: new Map([
            ["amd/loader.js", Buffer.from(AMD_LOADER)],
            ["amd/editor/editor.main.js", Buffer.from("// the module never calls define\n")],
          ]),
        },
      ]),
    );
    expect(error.message).toMatch(/did not define/);
  });

  test("fails, and does not hang, when the loader never calls back: the in-page timeout writes its error", async () => {
    const error = await failure(
      amdTest(
        [
          {
            name: "fixture amd",
            load: "amd",
            npm: "fixture",
            loader: "amd/loader.js",
            dir: "amd",
            modules: ["vs/editor/editor.main"],
            files: new Map([["amd/loader.js", Buffer.from("globalThis.require = function () {};\nrequire.config = function () {};\n")]]),
          },
        ],
        { pageTimeoutMs: 500 },
      ),
    );
    expect(error.message).toMatch(/did not finish loading within/);
  });

  test("fails when the loader file itself is missing", async () => {
    const error = await failure(
      amdTest([
        {
          name: "fixture amd",
          load: "amd",
          npm: "fixture",
          loader: "amd/loader.js",
          dir: "amd",
          modules: ["vs/editor/editor.main"],
          files: new Map([["amd/editor/editor.main.js", Buffer.from(AMD_MODULE)]]),
        },
      ]),
    );
    expect(error.message).toMatch(/could not load \/fixture\/amd\/loader\.js/);
  });
});

describe("the runtime page (BND3-3): the async page waits for its loads and holds the programs", () => {
  test("a module script is imported by URL, the global is merged, and the programs run only after the loads settle", () => {
    const html = pageHtml(
      [
        { kind: "classic", source: "/*LIB*/" },
        { kind: "module", url: "fixture/lib.js", global: "NsLib" },
        { kind: "amd", loaderUrl: "fixture/amd/loader.js", dirUrl: "fixture/amd", prefix: "vs", modules: ["vs/editor/editor.main"] },
      ],
      { fixture: "fixture/lib.js" },
      "/*ORACLE*/",
      "/*PROGRAM*/",
    );
    expect(html).toContain('<script type="importmap">');
    expect(html.indexOf("/*LIB*/")).toBeLessThan(html.indexOf("/*ORACLE*/"));
    expect(html).toContain('"global":"NsLib"'); // the plans travel as JSON, before the held programs
    expect(html).toContain('<script type="text/plain" id="oracle-src">');
    expect(html).toContain('<script type="text/plain" id="program-src">');
    expect(html.indexOf("/*ORACLE*/")).toBeLessThan(html.indexOf("/*PROGRAM*/"));
    expect(html).toContain("Promise.allSettled");
    expect(html).toContain("did not finish loading within");
  });

  test("a page without an async script is the classic page: everything inline, nothing held", () => {
    const html = pageHtml([{ kind: "classic", source: "/*LIB*/" }], {}, "/*ORACLE*/", "/*PROGRAM*/");
    expect(html).not.toContain("text/plain");
    expect(html).not.toContain("importmap");
    expect(html.indexOf("/*LIB*/")).toBeLessThan(html.indexOf("/*ORACLE*/"));
    expect(html.indexOf("/*ORACLE*/")).toBeLessThan(html.indexOf("/*PROGRAM*/"));
  });
});
