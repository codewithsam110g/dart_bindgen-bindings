# Roadmap

Each milestone gets one or more briefs in [`milestones/`](milestones/) before implementation starts. A milestone closes
when its acceptance criteria are verified and the user has reviewed it. Status is updated at every merge.

The rounds BND-1 to BND-4 were planned in the generator repository; their briefs and rulings are in its
[`docs/milestones/`](https://github.com/codewithsam110g/dart_bindgen/tree/dev/docs/milestones).

| M | Title | Outcome | Status |
|---|-------|---------|--------|
| BND-1 to BND-4 | The build and 22 libraries | Every offered library builds, passes every check and rebuilds byte-identically, against a local generator build | Done (2026-12-20) |
| R1 | First release | The published dart_bindgen 2.0.0 is pinned, all 22 packages are released with attestations, and the `dart pub` index is on `pub-index` ([procedures/first-release.md](procedures/first-release.md)) | Done (2026-12-26, PR #1): all 22 released, immutable and attested; both machines agreed on every hash |
| R2 | More libraries | highlight.js (needs a CommonJS loading path, D-09), lodash (needs the generator's module augmentations), ol's `layer/Tile` and `source/OSM` (generator I-21) | Planned |

**Not planned:** maplibre-gl, while its typings contradict their own licence (D-10); @types/google.maps, whose library is
not distributed on npm.

**Small things to pick up:** version numbers in two unit tests are written out instead of read from the configs; each
round should record the one generator build it used for every package.

**Status values:** Planned · Brief drafted · In progress · Done (date, links to brief and fix rounds) · Dropped (reason).
