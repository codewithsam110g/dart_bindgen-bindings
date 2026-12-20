import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CheckFailure } from "./errors.ts";
import { run, tail, type Workspace } from "./dart.ts";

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
 * The page. The real library's browser builds load first, then the oracle (plain JavaScript that makes the
 * calls directly and reports each answer with `emit(line)`), then the compiled Dart program, whose `print` goes
 * to `dartPrint`. The page ends by writing its result into the DOM as JSON, which `--dump-dom` prints.
 *
 * Every script is written into the page itself, not loaded from a file: Chrome hides the message of an error
 * thrown by a script from another file URL ("Script error."), and an inline script keeps it.
 */
export function pageHtml(libraries: string[], oracle: string, program: string): string {
  const inline = (source: string): string => `<script>\n${source.replace(/<\/(script)/gi, "<\\/$1")}\n</script>`;
  return [
    `<!doctype html>`,
    `<meta charset="utf-8">`,
    `<body>`,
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
    ...libraries.map(inline),
    inline(oracle),
    inline(program),
    `<script>`,
    `var holder = document.createElement("script");`,
    `holder.type = "application/json";`,
    `holder.id = "result";`,
    // "<" is escaped so that nothing in the result can end the element early.
    `holder.textContent = JSON.stringify(window.__result).replace(/</g, "\\u003c");`,
    `document.body.appendChild(holder);`,
    `</script>`,
    ``,
  ].join("\n");
}

export function parseDump(dom: string): PageResult | undefined {
  const match = /<script type="application\/json" id="result">([\s\S]*?)<\/script>/.exec(dom);
  if (!match) return undefined;
  return JSON.parse(match[1]!) as PageResult;
}

export interface RuntimeTest {
  /** The Dart program, `libraries/<name>/runtime/main.dart`. */
  program: string;
  /** The plain JavaScript that makes the same calls. */
  oracle: string;
  /** The answers, committed. */
  expected: string;
  /** The real library's browser builds, in load order: the file name in the page, and its content. */
  scripts: { name: string; data: Uint8Array }[];
}

/**
 * BND1-3: compiles the library's runtime program with dart2js and runs it in headless Chrome against the real
 * library. It passes only when the Dart program's output, the oracle's output (the same calls made in plain
 * JavaScript) and the committed answers are all the same, line for line. A missing Chrome is a failure, never a
 * skip: a check that can silently not run is no check.
 */
export async function checkRuntime(
  workspace: Workspace,
  test: RuntimeTest,
  options: { timeoutMs?: number; /** A Chrome to use; `null` means none was found. */ chrome?: string | null } = {},
): Promise<PageResult> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const chrome = options.chrome === undefined ? findChrome() : (options.chrome ?? undefined);
  if (!chrome) throw new CheckFailure("runtime", "no Chrome found: install Chrome or Chromium, or set CHROME_BIN");

  const dir = join(workspace.harnessDir, "runtime");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(workspace.harnessDir, "runtime_main.dart"), test.program);
  const compile = await run("dart", ["compile", "js", "-o", join(dir, "main.js"), "runtime_main.dart"], { cwd: workspace.harnessDir, env: workspace.env });
  if (compile.code !== 0) throw new CheckFailure("runtime", [`the runtime program did not compile with dart2js:`, ...tail(compile.output).split("\n")]);

  const decoder = new TextDecoder("utf-8");
  writeFileSync(
    join(dir, "index.html"),
    pageHtml(test.scripts.map((script) => decoder.decode(script.data)), test.oracle, readFileSync(join(dir, "main.js"), "utf8")),
  );

  // A throwaway profile, so nothing of any real browser profile is read or written.
  const profile = mkdtempSync(join(tmpdir(), "bindings-chrome-"));
  let dom: string;
  try {
    const result = await run(
      chrome,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        ...(process.env.BINDINGS_CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
        `--user-data-dir=${profile}`,
        "--virtual-time-budget=15000",
        "--dump-dom",
        pathToFileURL(join(dir, "index.html")).href,
      ],
      { cwd: dir, timeoutMs },
    );
    dom = result.output;
  } finally {
    rmSync(profile, { recursive: true, force: true });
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

