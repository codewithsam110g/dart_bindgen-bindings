# Decisions (full log)

Every decision ever made here, in order, with its reasons: accepted, superseded, deferred and pending alike. This file
is **append-only**. The only edit to an existing entry is its **Status** line, when a later decision supersedes or
refines it, or when a pending or observed one is settled.

What is in force now is listed in [decisions.md](decisions.md). Nobody needs to read this file through: open the
entries a brief cites, by ID (`### D-NN`).

**Entry format**

```
### D-NN: short title
- **Status:** Accepted | Superseded by D-NN | Refined by D-NN | Deferred | Pending | Observed
- **Scope:** global | area: <name>
- **Date:** YYYY-MM-DD
- **Decision:** what was decided, as precisely as it needs to be.
- **Why:** the reasons, and the alternatives turned down.
- **Supersedes:** D-NN: what changed and why the old decision no longer holds.   (only when it replaces one)
- **Ref:** a doc, an ADR, a brief item.                                           (optional)
```

A superseding entry carries enough of the old decision's story that a reader understands the change without opening
the old entry; the old entry stays for the rest.

---

### D-01: Name and place
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-20
- **Decision:** The project is **dart_bindgen-bindings**, public at `github.com/codewithsam110g/dart_bindgen-bindings`: ready-made Dart bindings for npm libraries, built by dart_bindgen.
- **Why:** Bindings have their own inputs, releases and contributors, so they are kept apart from the generator and the site (generator D-47).

### D-02: Licence
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-20
- **Decision:** The build tool is under **Apache-2.0**. Each package carries the licence of its typings, which must be MIT, ISC, Apache-2.0, BSD-2-Clause or BSD-3-Clause (generator D-47).
- **Why:** The same licence as the generator; the package licence is not ours to choose.
- **Ref:** D-10

### D-03: Process
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-25
- **Decision:** **D3** (docs-driven development), per `docs/process.md`: decisions and briefs are written before the code, and `docs/` is the only shared state.
- **Why:** The rounds BND-1 to BND-4 ran under the generator's D3 docs. The repository now has its own, so it can be worked on without the generator's.
- **Ref:** [process.md](process.md)

### D-04: Commits and attribution
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-25
- **Decision:** Implementation agents never commit. The planner commits approved briefs and verified work after review. No AI attribution in commits, pull requests, code or package contents.
- **Why:** A commit is the record of what was reviewed.
- **Ref:** [process.md](process.md)

### D-05: The generator's decisions bind here and stay there
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-25
- **Decision:** Decisions about what the bindings promise are made in the generator repository and are not copied: **generator D-47** (verifiable bindings installed with `dart pub`), **D-52** (archives are release assets, built with the published generator), **D-54** (linked typings are bundled), **D-55** (archive format) and **D-56** (what the checks promise). They are cited as "generator D-NN". A bare `D-NN` in this repository is one of its own. Changing one of those five is a decision in the [generator's log](https://github.com/codewithsam110g/dart_bindgen/blob/dev/docs/decisions-log.md).
- **Why:** Two copies of one decision drift apart, and the generator, this repository and the site all depend on these five.

### D-06: Branches
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-25
- **Decision:** `dev` is the working branch. `main` moves only through a pull request from `dev` that the owner merges, and a push to `main` is what releases packages. Until the first release `main` holds the build as it was made public.
- **Why:** The release job runs on every push to `main`, so day-to-day work on `main` would publish by accident as soon as the published generator is pinned.
- **Ref:** `.github/workflows/bindings.yml`

### D-07: One JSON config per library, one definition of the format
- **Status:** Accepted
- **Scope:** area: config
- **Date:** 2026-12-20
- **Decision:** Each library has one `library.json`; `libraries/index.json` is a sorted array of `{ npm, name }`. Unknown fields, ranges, tags and duplicate names are errors. A version is exact, with an optional prerelease. `src/config.ts` is the only definition of the format; there is no separate schema file.
- **Why:** Node reads JSON with nothing installed and it has one way to write each value. An array shows a duplicate that `JSON.parse` would hide in an object. Turned down: YAML (ambiguous values), a JSON Schema beside the code (a second definition).
- **Ref:** [design.md](design.md), "Config and index"

### D-08: The generator runs through its command line in a clean environment
- **Status:** Accepted
- **Scope:** area: build
- **Date:** 2026-12-20
- **Decision:** The build runs the pinned `dart_bindgen` CLI twice from scratch, in directories of different depth, with only `PATH`, `LC_ALL=C` and `TZ=UTC` set and nothing but the recorded typings present. It uses the published generator from the lockfile; a local build (`--dev-generator`) marks the result not publishable.
- **Why:** The command line is the one interface every version has and the one a reader can run again. Different directories show a path that leaks into the output.
- **Ref:** [design.md](design.md), "The generator"; generator D-52

### D-09: Runtime tests run in headless Chrome against the real library
- **Status:** Accepted
- **Scope:** area: checks
- **Date:** 2026-12-20
- **Decision:** A library is offered only with a runtime test: a Dart program compiled with dart2js, a plain JavaScript oracle making the same calls, and committed answers, all three equal. The library's own browser build is loaded as a classic script, an ES module or AMD. A missing Chrome or a load that never settles fails the build and is never skipped. CommonJS builds cannot be tested, so highlight.js is not offered.
- **Why:** `dart analyze` and dart2js accept bindings that call the wrong thing. hls.js's bindings did: they compiled and every call failed (generator I-16). Turned down: Node with jsdom (a large dependency tree to pin, and not where the bindings run).
- **Ref:** [design.md](design.md), "The runtime page's loading paths"; generator D-56

### D-10: Config, npm metadata and licence text must agree
- **Status:** Accepted
- **Scope:** area: checks
- **Date:** 2026-12-20
- **Decision:** The licence in the config, the `license` field in npm's `package.json` and the LICENSE text must name the same licence. A phrase the check looks for must not depend on a style the licence does not fix (quote marks, the short Apache notice). A package that contradicts itself is not offered: maplibre-gl stays out while its `@maplibre/maplibre-gl-style-spec` declares ISC and ships BSD-3-Clause text (the owner, 2026-12-20).
- **Why:** The package tells users what they may do with it; a guess between two licences would be ours, not the author's.
- **Ref:** [design.md](design.md), "Licences"

### D-11: Revisions start after the first release
- **Status:** Accepted
- **Scope:** area: release
- **Date:** 2026-12-20
- **Decision:** A package version is the library's major and minor number plus our revision. Every package stays at revision 0 until its first release, whatever changes before that. After it, a released version is never replaced; a change raises the revision with a changelog entry.
- **Why:** Numbers that nobody could install would only confuse the first users.
- **Ref:** [CONTRIBUTING.md](../CONTRIBUTING.md), "Update a library"

### D-12: Everything a build uses is pinned
- **Status:** Accepted
- **Scope:** area: build
- **Date:** 2026-12-20
- **Decision:** Dependencies are exact versions, the package manager is pinned by hash, Node, Dart and `package:web` by version, and every GitHub Action by commit SHA with its version beside it. Tests check each of these.
- **Why:** Generator D-47 promises that a build can be reproduced, which one floating version would break.
- **Ref:** `test/unit/hygiene.test.ts`

### D-13: The workflow can write only where it releases
- **Status:** Accepted
- **Scope:** area: release
- **Date:** 2026-12-20
- **Decision:** The default token is read-only. Only the `release` and `index` jobs may write, only on `main`, after both builds agree and the tool and toolchain tests pass. Nothing from an event reaches a shell by interpolation. A release is made as a draft, filled, then published; one that exists must hold the same hash and is left alone.
- **Why:** A pull request must never be able to publish or change a package.
- **Ref:** `.github/workflows/bindings.yml`, `src/release.ts`; generator D-52
