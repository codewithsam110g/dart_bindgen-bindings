# CLAUDE.md: dart_bindgen-bindings

Builds, checks and releases ready-made Dart bindings for npm libraries with dart_bindgen.

## Source of truth

`docs/` is authoritative. Read `docs/decisions.md` (the decisions in force) before any change, and the parts of
`docs/architecture.md` and `docs/design.md` the work touches. A decision's reasons are in `docs/decisions-log.md`, by ID.
A bare `D-NN` is this repository's; "generator D-NN" is in the dart_bindgen repository (D-05). Don't contradict a
decision; propose a superseding one instead.

## Non-negotiables

- A push to `main` releases packages. Work on `dev`; `main` moves only through the owner's merge (D-06).
- Never edit generated Dart, and never weaken a check to let a library in (generator D-47, D-56).
- Every offered library has a runtime test against its real browser build (D-09).
- Everything a build uses is pinned (D-12). A local generator build is never publishable (D-08).
- A released version is never replaced; packages stay at revision 0 until their first release (D-11).
- The repository is public: no local paths, host names or tokens. No em dashes in documents (a test checks).
- No commits by implementation agents. No AI attribution anywhere (D-04).

## Process

D3, per `docs/process.md`: docs first, then code. Brief-sized work goes to an implementer, which builds only what the
current brief in `docs/milestones/` lists and proposes everything else; small work the session does itself.

## Commands

```
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test                      # fast, no network
pnpm validate                  # every config and the index
pnpm test:toolchain            # needs Dart and Chrome
pnpm test:pipeline             # the three launch libraries end to end
pnpm bindings build <name>     # one library; --dev-generator <tarball> for a local generator build
```
