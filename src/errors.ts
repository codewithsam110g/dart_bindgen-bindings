/** The checks the build enforces. Each one fails the build on its own and names itself in its error. */
export type CheckName =
  | "config"
  | "integrity"
  | "extraction"
  | "license"
  | "archive-contents"
  | "reproducible"
  | "dart-analyze"
  | "dart2js"
  | "dart2wasm"
  | "runtime"
  | "publishable";

/** A failed check. `check` says which one, so a test can show that this check, and no other, caught the input. */
export class CheckFailure extends Error {
  readonly check: CheckName;
  readonly problems: string[];

  constructor(check: CheckName, problems: string | string[]) {
    const list = Array.isArray(problems) ? problems : [problems];
    super(`${check}: ${list.length === 1 ? list[0] : `\n  - ${list.join("\n  - ")}`}`);
    this.name = "CheckFailure";
    this.check = check;
    this.problems = list;
  }
}
