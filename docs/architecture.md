# Architecture

*Decisions: D-05 to D-13, and the generator's D-47, D-52, D-54, D-55 and D-56. This page describes the system as it is meant to
be; how each step works in detail is in [design.md](design.md).*

## Purpose and scope

Turns npm typings into Dart packages that nobody has to trust blindly: built in CI from recorded public inputs,
reproducible byte for byte, checked against the real library, and installed with `dart pub`. It holds no hand-written
bindings, and it is not a place to fix the generator.

## Components

| Component | Responsibility | Depends on | Must not depend on |
|---|---|---|---|
| `libraries/` | One config and one runtime test per library, and the index of names | | Generated Dart |
| `src/config.ts`, `naming.ts` | Read and refuse configs; derive package names and versions | `libraries/` | The network |
| `src/npm.ts`, `tarball.ts` | Fetch npm tarballs, verify them, extract only typings and licence texts | npm | Registry metadata |
| `src/generator.ts` | Run the pinned generator in a clean environment | `dart_bindgen` | The caller's environment |
| `src/package.ts`, `archive.ts` | Write the Dart package and the archive bytes | `fflate` | `node:zlib` |
| `src/license.ts`, `dart.ts`, `runtime.ts` | The checks: licence, analyzer, dart2js, dart2wasm, Chrome | Dart, Chrome | Each other |
| `src/build.ts` | One build: twice from scratch, compare, check, write the archive and its record | all of the above | |
| `src/repository.ts`, `release.ts`, `plan.ts` | The `dart pub` index, releases that are never replaced, which libraries changed | `gh` | Local state |
| `.github/workflows/bindings.yml` | Build, rebuild on a second runner, attest, release, publish the index | the CLI | A local generator |

## Data flow

1. A pull request changes a config or a runtime test. CI builds the changed libraries twice and checks them.
2. A push to `main` builds them again on two runners, attests the archives and records, and makes one release per version.
3. `index` rebuilds the package index from every release's record and pushes it to the `pub-index` branch.
4. The site copies `pub-index` to `/pub`. `dart pub` reads the index there and downloads the archive from the release.

## Invariants

- Every check fails on its own, with its own name, on a broken input: `test/toolchain/build-failures.test.ts`,
  `test/toolchain/dart-checks.test.ts` (generator D-56).
- The same inputs give the same bytes: the build compares two, and a golden hash pins the format (generator D-55).
- A build with a local generator is never published: `pnpm bindings publishable`, run twice in CI (D-08).
- A released version is never replaced: `test/unit/` tests of `src/release.ts` with a fake `gh` (D-11, D-13).
- Only `release` and `index` can write: `test/unit/hygiene.test.ts` (D-13).

## Known gaps

- Nothing has been released, so attestations, release downloads and agreement between two machines are unproven until
  R1 ([roadmap.md](roadmap.md)). design.md lists each point.
- The checks use Dart 3.13.5. Dart 3.14 has been stable since 2026-12-22 and has not been tried here.
