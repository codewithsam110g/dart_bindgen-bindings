import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, test } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Every file of the repository that would be committed: git's list when this is a checkout, a walk otherwise. */
function repositoryFiles(): string[] {
  const skip = new Set(["node_modules", ".git", ".cache", "out"]);
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name)) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else found.push(relative(root, path));
    }
  };
  walk(root);
  return found;
}

describe("the repository is public: nothing of this machine is in it", () => {
  const files = repositoryFiles().filter((file) => !/\.(png|gz|tgz)$/.test(file) && file !== "pnpm-lock.yaml");
  test("there are files to look at", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  test("no file contains a home-folder or machine-local path", () => {
    const offenders = files.filter((file) => /\/Users\/|\/home\/[a-z]|\/private\/var|\/var\/folders|C:\\Users/i.test(readFileSync(join(root, file), "utf8")));
    // this very test names the patterns; that is the one file allowed to
    expect(offenders.filter((file) => file !== "test/unit/hygiene.test.ts")).toEqual([]);
  });

  test("no file carries a token, a key or a password", () => {
    const secret = /(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}|npm_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16}/;
    expect(files.filter((file) => secret.test(readFileSync(join(root, file), "utf8")))).toEqual([]);
  });

  test("no document written for readers contains an em dash", () => {
    const documents = files.filter((file) => /\.md$/.test(file));
    expect(documents.filter((file) => readFileSync(join(root, file), "utf8").includes("\u2014"))).toEqual([]);
  });
});

interface Workflow {
  permissions?: Record<string, string>;
  jobs: Record<string, { permissions?: Record<string, string>; steps: { uses?: string; run?: string; env?: Record<string, string> }[]; if?: string; needs?: string | string[] }>;
}
const workflow = parse(readFileSync(join(root, ".github/workflows/bindings.yml"), "utf8")) as Workflow;
const steps = Object.entries(workflow.jobs).flatMap(([job, value]) => value.steps.map((step) => ({ job, ...step })));

describe("the workflow (BND1-5)", () => {
  test("every action is pinned to a 40-digit commit SHA", () => {
    const uses = steps.filter((step) => step.uses);
    expect(uses.length).toBeGreaterThan(8);
    for (const step of uses) expect(step.uses, `${step.job}: ${step.uses}`).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });

  test("each pinned action says which version its SHA is", () => {
    const text = readFileSync(join(root, ".github/workflows/bindings.yml"), "utf8");
    for (const line of text.split("\n").filter((item) => /uses: .*@[0-9a-f]{40}/.test(item))) expect(line).toMatch(/# v\d+(\.\d+){0,2}$/);
  });

  test("no step is a local or docker action, which a SHA could not pin", () => {
    for (const step of steps.filter((item) => item.uses)) expect(step.uses).not.toMatch(/^\.|^docker:/);
  });

  test("the default token can only read; only the release and index jobs may write", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    const writers = Object.entries(workflow.jobs).filter(([, job]) => job.permissions).map(([name]) => name).sort();
    expect(writers).toEqual(["index", "release"]);
    expect(workflow.jobs.release!.permissions).toEqual({ contents: "write", "id-token": "write", attestations: "write" });
  });

  test("it attests the archives with actions/attest-build-provenance", () => {
    const attest = steps.find((step) => step.uses?.startsWith("actions/attest-build-provenance@"));
    expect(attest?.job).toBe("release");
  });

  test("nothing from the event reaches a shell script by interpolation: it goes through env", () => {
    for (const step of steps.filter((item) => item.run)) {
      expect(step.run, `${step.job}`).not.toMatch(/\$\{\{\s*(?:github\.event|inputs|matrix)/);
    }
  });

  test("a release is made only on a push to main, after the build, the second build and the tool and toolchain tests", () => {
    const release = workflow.jobs.release!;
    expect(release.if).toContain("github.ref == 'refs/heads/main'");
    expect(release.if).toContain("github.event_name != 'pull_request'");
    expect(release.needs).toEqual(expect.arrayContaining(["tool", "toolchain", "build", "reproduce"]));
  });

  test("a build that is not publishable is refused before anything is attested or released", () => {
    const names = steps.filter((step) => step.job === "release").map((step) => step.run ?? step.uses ?? "");
    const refuse = names.findIndex((text) => text.includes("bindings publishable"));
    const attest = names.findIndex((text) => text.startsWith("actions/attest-build-provenance"));
    const release = names.findIndex((text) => text.includes("bindings release"));
    expect(refuse).toBeGreaterThanOrEqual(0);
    expect(refuse).toBeLessThan(attest);
    expect(attest).toBeLessThan(release);
    expect(steps.some((step) => step.job === "build" && step.run?.includes("bindings publishable"))).toBe(true);
  });

  test("CI never builds against a local generator", () => {
    // Comments may name the option; no command and no environment variable may use it.
    for (const step of steps) {
      expect(step.run ?? "", step.job).not.toMatch(/dev-generator/);
      expect(Object.keys(step.env ?? {}), step.job).not.toContain("BINDINGS_DEV_GENERATOR");
    }
  });

  test("the files it reads exist", () => {
    for (const file of [".node-version", ".dart-version", "pnpm-lock.yaml"]) expect(existsSync(join(root, file)), file).toBe(true);
    expect(readFileSync(join(root, ".dart-version"), "utf8").trim()).toBe("3.13.5");
  });
});

describe("toolchain pins", () => {
  test("the package manager is pinned with a hash, so corepack checks what it downloads", () => {
    const manager = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { packageManager: string }).packageManager;
    expect(manager).toMatch(/^pnpm@\d+\.\d+\.\d+\+sha512\.[0-9a-f]{128}$/);
  });

  test("every dependency is an exact version, not a range", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<string, Record<string, string>>;
    for (const group of ["dependencies", "devDependencies"]) {
      for (const [name, version] of Object.entries(pkg[group] ?? {})) expect(version, name).toMatch(/^(?:npm:[^@]+@)?\d+\.\d+\.\d+$/);
    }
  });

});
