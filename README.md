# dart_bindgen-bindings

This repository builds Dart bindings for npm libraries with [dart_bindgen](https://github.com/codewithsam110g/dart_bindgen) and turns each one into a package that `dart pub` can install. Every package is made from inputs that are written down in this repository, so anyone can rebuild a package and compare the result with the one they installed. The packages hold no hand-written code. The only Dart written by hand in this repository is the runtime test of each library, which is never shipped.

This repository is public: <https://github.com/codewithsam110g/dart_bindgen-bindings>. Nothing has been released yet. dart_bindgen 2.0.0 is not on npm, so the libraries below build with a local build of dart_bindgen made from its repository, and their packages are marked as not publishable until 2.0.0 is released and the packages are built and released from it. The commands below show how installing and checking a package will work, and the URL of the package repository is the planned one. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to add a library, and [docs/design.md](docs/design.md) gives the reason for each choice in the build and lists what only a first run on GitHub can show.

## Libraries

| Package | Built from | Licence of the typings | Version |
|---|---|---|---|
| `bindgen_cesium` | cesium 1.148.1 | Apache-2.0 | 1.148.0 |
| `bindgen_chart_js` | chart.js 4.6.3, with @kurkle/color 0.6.6 | MIT | 4.6.0 |
| `bindgen_codemirror_view` | @codemirror/view 6.44.3, with @codemirror/state 6.7.6, style-mod 4.1.5 | MIT | 6.44.0 |
| `bindgen_dayjs` | dayjs 1.11.23 | MIT | 1.11.0 |
| `bindgen_h3_js` | h3-js 4.5.0 | Apache-2.0 | 4.5.0 |
| `bindgen_hls_js` | hls.js 1.7.5 | Apache-2.0 | 1.7.0 |
| `bindgen_konva` | konva 10.14.0 | MIT | 10.14.0 |
| `bindgen_marked` | marked 18.4.1 | MIT | 18.4.0 |
| `bindgen_monaco_editor` | monaco-editor 0.58.0 | MIT | 0.58.0 |
| `bindgen_ol` | ol 10.11.0, with geotiff 3.1.0-beta.0, @types/rbush 4.0.0 | BSD-2-Clause | 10.11.0 |
| `bindgen_pdfjs_dist` | pdfjs-dist 6.5.438 | Apache-2.0 | 6.5.0 |
| `bindgen_phaser` | phaser 4.3.0 | MIT | 4.3.0 |
| `bindgen_pixi_js` | pixi.js 8.23.0, with @types/earcut 3.0.0, colord 2.14.1, eventemitter3 5.0.4, tiny-lru 11.4.7 | MIT | 8.23.0 |
| `bindgen_rxjs` | rxjs 7.8.2 | Apache-2.0 | 7.8.0 |
| `bindgen_socket_io_client` | socket.io-client 4.8.4, with @socket.io/component-emitter 3.1.2, engine.io-client 6.6.9, engine.io-parser 5.2.3, socket.io-parser 4.2.8 | MIT | 4.8.0 |
| `bindgen_tone` | tone 15.1.22, with automation-events 7.1.19, standardized-audio-context 25.3.77 | MIT | 15.1.0 |
| `bindgen_types_d3` | @types/d3 7.4.3, with its 31 linked typings packages | MIT | 7.4.0 |
| `bindgen_types_howler` | @types/howler 2.2.13 | MIT | 2.2.0 |
| `bindgen_types_jquery` | @types/jquery 4.0.1, with jquery 4.0.0 | MIT | 4.0.0 |
| `bindgen_types_leaflet` | @types/leaflet 1.9.23, with @types/geojson 7946.0.16 | MIT | 1.9.0 |
| `bindgen_types_matter_js` | @types/matter-js 0.20.2 | MIT | 0.20.0 |
| `bindgen_types_three` | @types/three 0.187.0, with @types/webxr 0.5.24 | MIT | 0.187.0 |

The list is the subset of the dart_bindgen project's 26 real packages that meets the bar: a library is added when its package builds, passes every check and rebuilds byte-identically. The libraries still not listed are @types/google.maps (the library is not distributed on npm), @types/lodash, highlight.js and maplibre-gl; [docs/design.md](docs/design.md) says which reason each one has.

A package is named `bindgen_` followed by the npm name in lowercase, with the leading `@` dropped and every other character that is not a letter or a digit turned into `_`. The first two numbers of its version are those of the library, and the last number counts our own revisions of the bindings for that library version.

## Install a package

The packages come from a package repository that the dart_bindgen site serves, not from pub.dev. Add the one you need to `pubspec.yaml`:

```yaml
dependencies:
  bindgen_h3_js:
    hosted: https://dart-bindgen.ssrk.dev/pub
    version: ">=4.5.0 <4.6.0"
```

Each package contains the bindings only. The JavaScript library is not included, so the page that runs your program has to load it first. A package needs Dart 3.4 or later and `package:web`, which `dart pub get` adds by itself.

## Check a package

1. `dart pub get` downloads the archive and compares it with the SHA-256 hash that the package repository lists. A mismatch stops the install. The hash is then written to `pubspec.lock`. This shows that the archive is the one the repository listed.
2. `gh attestation verify bindgen_h3_js-4.5.0.tar.gz --repo codewithsam110g/dart_bindgen-bindings` checks the signed build attestation that the build workflow made for the archive. This shows that the archive was built by that workflow from a given commit of this repository, and the commit shows every input.
3. Rebuilding the package shows that the inputs lead to the archive. Check out the release tag of the package, run `pnpm install --frozen-lockfile` and `pnpm bindings build bindgen_h3_js`, and compare `sha256sum` of the result with the published hash. The archive is a plain tar inside gzip with a fixed order, time and owner, and its compression is done in JavaScript that the lockfile pins, so the bytes do not depend on the machine.

Use `dart pub get --enforce-lockfile` where an install has to be repeatable, such as in CI. Tried with Dart 3.13.5, a plain `dart pub get` that finds an archive whose hash differs from the one in `pubspec.lock` prints a warning and writes the new hash to the lock file, and only `--enforce-lockfile` stops with an error.

## What a package has to pass

The build refuses to produce a package unless all of these hold, and each one has a test that shows it failing on a deliberately broken input.

- The npm tarballs match the integrity hashes recorded in the library's config, and only typings, `package.json` and licence texts are taken from them.
- The typings are under MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0 or ISC, npm's metadata and the config agree, and the LICENSE file reads as that licence. The licence texts travel with the package.
- The archive contains `lib/**/*.dart`, `pubspec.yaml`, `LICENSE`, `README.md` and `CHANGELOG.md`, and nothing else.
- Two builds from the same inputs, in different directories, give the same archive.
- `dart analyze` reports nothing at all, and dart2js and dart2wasm compile a program that imports every library of the package.
- A Dart program using the bindings, compiled with dart2js and run in headless Chrome against the real library, prints the same answers as plain JavaScript making the same calls and as the answers committed in the repository.

## Build locally

You need the Node.js version in `.node-version`, pnpm (`corepack enable` installs the pinned one), the Dart SDK in `.dart-version` and Chrome or Chromium. Once dart_bindgen 2.0.0 is released and listed in `package.json`:

```sh
pnpm install --frozen-lockfile
pnpm validate
pnpm bindings build bindgen_h3_js
```

Until then, a build needs the tarball that `npm pack` makes of a local dart_bindgen checkout, and what it produces is marked as a development build that CI refuses:

```sh
pnpm bindings build bindgen_h3_js --dev-generator /path/to/dart_bindgen-2.0.0-dev.tgz
```

The archive and a `.build.json` record are written to `out/`. `pnpm test` runs the fast tests. `pnpm test:toolchain` runs the tests that need Dart and Chrome, and `pnpm test:pipeline` builds the three launch libraries against the tarball that `BINDINGS_DEV_GENERATOR` names.
