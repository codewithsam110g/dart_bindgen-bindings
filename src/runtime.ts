import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { CheckFailure } from "./errors.ts";
import { run, tail, type Workspace } from "./dart.ts";
import { startStaticServer, type RunningServer } from "./serve.ts";

/** Where to find headless Chrome: `CHROME_BIN`, then the usual places. */
export function findChrome(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const candidates = [
    env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ...["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].flatMap((name) =>
      (env.PATH ?? "").split(":").filter(Boolean).map((dir) => join(dir, name)),
    ),
  ];
  return candidates.find((candidate): candidate is string => Boolean(candidate) && existsSync(candidate!));
}

/**
 * What the runtime test gives back from the page: the lines the Dart program printed, the lines the plain
 * JavaScript oracle printed for the same calls, and every error the page raised.
 */
export interface PageResult {
  dart: string[];
  oracle: string[];
  errors: string[];
}

/**
 * One script of the runtime page (BND3-3). A classic script is written into the page itself, as every page
 * before BND3-3 held it. A module or an AMD build cannot: Chrome refuses an ES module from a `file://` URL, so
 * the page is served from a loopback static server and the scripts load from it, and the page waits for them
 * before it runs the oracle and the program.
 */
export interface PageScript {
  kind: "classic" | "module" | "amd";
  /** classic: the source, inlined into the page. */
  source?: string;
  /** module: the file's URL, relative to the page. */
  url?: string;
  /** module: the global the module's namespace is merged into. */
  global?: string;
  /** amd: the loader's URL, relative to the page. */
  loaderUrl?: string;
  /** amd: the served directory's URL: the value of the one `require.config` paths entry. */
  dirUrl?: string;
  /** amd: the `require.config` paths key: the first segment of the module IDs. */
  prefix?: string;
  /** amd: the AMD module IDs to require after the loader. */
  modules?: string[];
}

/** The in-page timeout of an async page, in virtual milliseconds: after it the page records an error and snapshots anyway. */
export const PAGE_TIMEOUT_MS = 30_000;
/** The virtual time budget of an async page: longer than the in-page timeout, so the timeout can write its error. */
const ASYNC_VIRTUAL_TIME_BUDGET_MS = 60_000;
/** The virtual time budget of a classic page, as every page before BND3-3 used it. */
const CLASSIC_VIRTUAL_TIME_BUDGET_MS = 15_000;

/** `</script` inside a script source cannot end the element early. */
function escapeScript(source: string): string {
  return source.replace(/<\/(script)/gi, "<\\/$1");
}

/** The header every page starts with: the result store, the error capture, and the two emit functions. */
function headerScript(): string {
  return [
    `<script>`,
    `window.__result = { dart: [], oracle: [], errors: [] };`,
    // The capture phase also sees a script that failed to load, which does not bubble to the window.
    `window.addEventListener("error", function (event) {`,
    `  var target = event.target;`,
    `  window.__result.errors.push(target && target.src ? "could not load " + target.src : String(event.message || event.error));`,
    `}, true);`,
    `window.addEventListener("unhandledrejection", function (event) { window.__result.errors.push("unhandled rejection: " + String(event.reason)); });`,
    `function emit(line) { window.__result.oracle.push(String(line)); }`,
    `self.dartPrint = function (line) { window.__result.dart.push(String(line)); };`,
    `</script>`,
  ].join("\n");
}

/** The element the page ends by writing its result into, which `--dump-dom` prints. */
const WRITE_RESULT = [
  `var holder = document.createElement("script");`,
  `holder.type = "application/json";`,
  `holder.id = "result";`,
  // "<" is escaped so that nothing in the result can end the element early.
  `holder.textContent = JSON.stringify(window.__result).replace(/</g, "\\u003c");`,
  `document.body.appendChild(holder);`,
].join("\n");

/**
 * A page of only classic scripts: exactly the page every library before BND3-3 ran with. The real library's
 * browser builds load first, then the oracle (plain JavaScript that makes the calls directly and reports each
 * answer with `emit(line)`), then the compiled Dart program, whose `print` goes to `dartPrint`. Everything is
 * written into the page itself, not loaded from a file: Chrome hides the message of an error thrown by a script
 * from another file URL ("Script error."), and an inline script keeps it.
 */
function classicPageHtml(sources: string[], oracle: string, program: string): string {
  const inline = (source: string): string => `<script>\n${escapeScript(source)}\n</script>`;
  return [
    `<!doctype html>`,
    `<meta charset="utf-8">`,
    `<body>`,
    headerScript(),
    ...sources.map(inline),
    inline(oracle),
    inline(program),
    `<script>`,
    WRITE_RESULT,
    `</script>`,
    ``,
  ].join("\n");
}

/**
 * The page of an async build: the classic scripts inline as before, the module and AMD scripts load from the
 * server the page is served from, and the oracle and the program run only when every load has settled. A load
 * that fails is an error in the result; a load that never settles is caught by the in-page timeout, which
 * writes its own error and snapshots anyway, so a hung page fails the test instead of hanging it.
 */
function asyncPageHtml(scripts: PageScript[], importMap: Record<string, string>, oracle: string, program: string, pageTimeoutMs: number): string {
  const inline = (source: string): string => `<script>\n${escapeScript(source)}\n</script>`;
  const held = (id: string, source: string): string => `<script type="text/plain" id="${id}">\n${escapeScript(source)}\n</script>`;
  // The plans travel as JSON; a "</script" inside a URL could not end the element early either.
  const plans = JSON.stringify(
    scripts.map((script) =>
      script.kind === "module"
        ? { kind: "module", url: script.url, global: script.global }
        : { kind: "amd", loaderUrl: script.loaderUrl, dirUrl: script.dirUrl, prefix: script.prefix, modules: script.modules },
    ),
  ).replace(/<\/(script)/gi, "<\\/$1");
  const hasImportMap = Object.keys(importMap).length > 0;
  return [
    `<!doctype html>`,
    `<meta charset="utf-8">`,
    `<body>`,
    headerScript(),
    ...(hasImportMap ? [`<script type="importmap">`, JSON.stringify({ imports: importMap }), `</script>`] : []),
    ...scripts.filter((script) => script.kind === "classic").map((script) => inline(script.source!)),
    held("oracle-src", oracle),
    held("program-src", program),
    `<script type="module">`,
    `const PLANS = ${plans};`,
    `const TIMEOUT_MS = ${pageTimeoutMs};`,
    `let snapshotWritten = false;`,
    `function writeResult() {`,
    `  snapshotWritten = true;`,
    `  ${WRITE_RESULT}`,
    `}`,
    `// A script held in the page runs where it is put: the holder's text, appended as a classic script.`,
    `function runHeld(id) {`,
    `  var holder = document.getElementById(id);`,
    `  var script = document.createElement("script");`,
    `  script.textContent = holder.textContent;`,
    `  document.body.appendChild(script);`,
    `}`,
    `async function runModule(plan) {`,
    `  return await import(plan.url);`,
    `}`,
    `function runAmd(plan) {`,
    `  return new Promise(function (resolve, reject) {`,
    `    var script = document.createElement("script");`,
    `    script.src = plan.loaderUrl;`,
    `    script.onload = function () {`,
    `      try {`,
    `        require.config({ paths: { [plan.prefix]: plan.dirUrl } });`,
    `        require(plan.modules, function () { resolve(); }, reject);`,
    `      } catch (error) { reject(error); }`,
    `    };`,
    `    script.onerror = function () { reject(new Error("could not load " + plan.loaderUrl)); };`,
    `    document.body.appendChild(script);`,
    `  });`,
    `}`,
    `var timeout = setTimeout(function () {`,
    `  if (!snapshotWritten) {`,
    `    window.__result.errors.push("the page did not finish loading within " + TIMEOUT_MS + "ms");`,
    `    writeResult();`,
    `  }`,
    `}, TIMEOUT_MS);`,
    `var namespaces = {};`,
    `Promise.allSettled(PLANS.map(function (plan, index) {`,
    `  return (plan.kind === "module" ? runModule(plan) : runAmd(plan)).then(function (namespace) { namespaces[index] = namespace; });`,
    `})).then(function (results) {`,
    `  results.forEach(function (result, index) {`,
    `    if (result.status === "rejected") {`,
    `      var plan = PLANS[index];`,
    `      var what = plan.kind === "amd" ? plan.loaderUrl : plan.url;`,
    `      window.__result.errors.push("could not load " + what + ": " + String(result.reason && result.reason.message || result.reason));`,
    `    }`,
    `  });`,
    `  // One global can be built from several modules (@codemirror/view's CM is view, state and style-mod).`,
    `  // The merge runs in plan order, so it does not depend on which load finished first.`,
    `  PLANS.forEach(function (plan, index) {`,
    `    if (plan.kind === "module" && plan.global && namespaces[index]) {`,
    `      window[plan.global] = Object.assign(window[plan.global] ?? {}, namespaces[index]);`,
    `    }`,
    `  });`,
    `  clearTimeout(timeout);`,
    `  runHeld("oracle-src");`,
    `  runHeld("program-src");`,
    `  writeResult();`,
    `});`,
    `</script>`,
    ``,
  ].join("\n");
}

/** The runtime page for these scripts. Without an async script it is the classic page, byte for byte as before. */
export function pageHtml(scripts: PageScript[], importMap: Record<string, string>, oracle: string, program: string, options: { pageTimeoutMs?: number } = {}): string {
  if (scripts.every((script) => script.kind === "classic")) {
    return classicPageHtml(scripts.map((script) => script.source!), oracle, program);
  }
  return asyncPageHtml(scripts, importMap, oracle, program, options.pageTimeoutMs ?? PAGE_TIMEOUT_MS);
}

export function parseDump(dom: string): PageResult | undefined {
  const match = /<script type="application\/json" id="result">([\s\S]*?)<\/script>/.exec(dom);
  if (!match) return undefined;
  return JSON.parse(match[1]!) as PageResult;
}

/**
 * One script of the runtime test, as `build.ts` resolves it from the config: what to load, how, and its bytes.
 * A classic script is inlined into the page; a module is written beside the page and imported from the server;
 * an AMD build's directory is written beside the page and loaded with the package's own loader.
 */
export interface RuntimeScript {
  /** The label in error messages: `<npm> <file>` or `<npm> <dir>`. */
  name: string;
  /** How the page loads it. */
  load: "classic" | "module" | "amd";
  /** classic and module: the file's bytes. */
  data?: Uint8Array;
  /** module: where the file is written and served, under the page's directory: `<npm>/<file>`. */
  servePath?: string;
  /** module: the global the module's namespace is merged into, when the config gives one. */
  global?: string;
  /** amd: the package's name: the served directory's first part. */
  npm?: string;
  /** amd: the directory's files, keyed by the path inside the package. */
  files?: ReadonlyMap<string, Uint8Array>;
  /** amd: the loader's file, keyed as in `files`. */
  loader?: string;
  /** amd: the directory the loader and the modules live in, as the config gives it. */
  dir?: string;
  /** amd: the AMD module IDs to require after the loader. */
  modules?: string[];
}

export interface RuntimeTest {
  /** The Dart program, `libraries/<name>/runtime/main.dart`. */
  program: string;
  /** The plain JavaScript that makes the same calls. */
  oracle: string;
  /** The answers, committed. */
  expected: string;
  /** The real library's browser builds, in load order. */
  scripts: RuntimeScript[];
}

/**
 * BND1-3, BND3-3: compiles the library's runtime program with dart2js and runs it in headless Chrome against
 * the real library. It passes only when the Dart program's output, the oracle's output (the same calls made in
 * plain JavaScript) and the committed answers are all the same, line for line. A missing Chrome is a failure,
 * never a skip: a check that can silently not run is no check. A page whose loads never settle fails the same
 * way, through the in-page timeout and Chrome's wall-clock timeout.
 */
export async function checkRuntime(
  workspace: Workspace,
  test: RuntimeTest,
  options: { timeoutMs?: number; pageTimeoutMs?: number; /** A Chrome to use; `null` means none was found. */ chrome?: string | null } = {},
): Promise<PageResult> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const chrome = options.chrome === undefined ? findChrome() : (options.chrome ?? undefined);
  if (!chrome) throw new CheckFailure("runtime", "no Chrome found: install Chrome or Chromium, or set CHROME_BIN");

  const dir = join(workspace.harnessDir, "runtime");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(workspace.harnessDir, "runtime_main.dart"), test.program);
  const compile = await run("dart", ["compile", "js", "-o", join(dir, "main.js"), "runtime_main.dart"], { cwd: workspace.harnessDir, env: workspace.env });
  if (compile.code !== 0) throw new CheckFailure("runtime", [`the runtime program did not compile with dart2js:`, ...tail(compile.output).split("\n")]);

  // Lay the scripts out: classic sources are inlined below; module and AMD files are written beside the page,
  // because a page served from the loopback server loads them from it (an ES module cannot load from file://).
  const decoder = new TextDecoder("utf-8");
  const write = (target: string, data: Uint8Array): void => {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
  };
  const pageScripts: PageScript[] = [];
  const importMap: Record<string, string> = {};
  // The page is served at the server's root, so every URL is root-relative: a module specifier without a
  // "./" or "/" prefix is a bare specifier, and one that is not in the import map fails to resolve.
  for (const script of test.scripts) {
    if (script.load === "module") {
      write(join(dir, script.servePath!), script.data!);
      pageScripts.push({ kind: "module", url: `/${script.servePath}`, global: script.global });
    } else if (script.load === "amd") {
      for (const [path, data] of script.files!) write(join(dir, script.npm!, ...path.split("/")), data);
      const prefix = script.modules![0]!.split("/")[0];
      if (script.modules!.some((module) => module.split("/")[0] !== prefix)) {
        throw new CheckFailure("runtime", [`${script.name}: its AMD module IDs do not share one first segment, so the loader has no single paths entry: ${script.modules!.join(", ")}`]);
      }
      pageScripts.push({ kind: "amd", loaderUrl: `/${script.npm}/${script.loader}`, dirUrl: `/${script.npm}/${script.dir}`, prefix, modules: script.modules });
    } else {
      pageScripts.push({ kind: "classic", source: decoder.decode(script.data) });
    }
  }
  // A bare specifier resolves to the module that serves its package: the one the global is built from when
  // there is one, the first of that package's modules otherwise.
  for (const script of test.scripts) {
    if (script.load === "module" && !script.global && !importMap[script.npm!]) importMap[script.npm!] = `/${script.servePath}`;
  }
  for (const script of test.scripts) {
    if (script.load === "module" && script.global) importMap[script.npm!] = `/${script.servePath}`;
  }

  const asyncPage = test.scripts.some((script) => script.load !== "classic");
  writeFileSync(
    join(dir, "index.html"),
    pageHtml(pageScripts, importMap, test.oracle, readFileSync(join(dir, "main.js"), "utf8"), { ...(options.pageTimeoutMs !== undefined ? { pageTimeoutMs: options.pageTimeoutMs } : {}) }),
  );

  // A throwaway profile, so nothing of any real browser profile is read or written.
  const profile = mkdtempSync(join(tmpdir(), "bindings-chrome-"));
  let server: RunningServer | undefined;
  let dom: string;
  try {
    if (asyncPage) {
      server = await startStaticServer({ root: dir });
    }
    const result = await run(
      chrome,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        // Headless Chrome has no GPU, and maplibre-gl's Map needs WebGL2: SwiftShader gives it in software,
        // the same bytes on every machine. A Chrome that does not know the flag ignores it.
        "--enable-unsafe-swiftshader",
        ...(process.env.BINDINGS_CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
        `--user-data-dir=${profile}`,
        `--virtual-time-budget=${asyncPage ? ASYNC_VIRTUAL_TIME_BUDGET_MS : CLASSIC_VIRTUAL_TIME_BUDGET_MS}`,
        "--dump-dom",
        asyncPage && server ? `${server.url}/index.html` : pathToFileURL(join(dir, "index.html")).href,
      ],
      { cwd: dir, timeoutMs },
    );
    dom = result.output;
  } finally {
    rmSync(profile, { recursive: true, force: true });
    if (server) await server.close();
  }

  const page = parseDump(dom);
  if (!page) throw new CheckFailure("runtime", ["Chrome gave no result page. The end of what it printed:", ...tail(dom, 15).split("\n")]);
  const problems: string[] = [];
  if (page.errors.length > 0) problems.push(...page.errors.map((error) => `page error: ${error}`));
  const expected = test.expected.replace(/\n$/, "").split("\n");
  const compare = (label: string, lines: string[]): void => {
    if (lines.length !== expected.length) problems.push(`${label} printed ${lines.length} lines, expected ${expected.length}`);
    expected.forEach((line, index) => {
      if (lines[index] !== line) problems.push(`${label} line ${index + 1}: got ${JSON.stringify(lines[index])}, expected ${JSON.stringify(line)}`);
    });
  };
  compare("the Dart program", page.dart);
  compare("the JavaScript oracle", page.oracle);
  if (problems.length > 0) throw new CheckFailure("runtime", problems);
  return page;
}
