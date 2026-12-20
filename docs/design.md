# Design notes

This note records the choices made in the first version of the build and the reason for each. The decisions that fix the goal are D-47 and D-52 in the dart_bindgen repository (`docs/decisions-log.md`): bindings for npm libraries are built only from recorded inputs, every archive is reproducible, allow-listed and checked, and the archives are release assets of this repository, listed by a static `dart pub` index that the dart_bindgen site serves.

Nothing described here has run on GitHub yet.

## What a build does

For one library, `pnpm bindings build <name>` does the following, and writes nothing to `out/` unless every step succeeds.

1. It reads the library's config and checks it.
2. It fetches the npm tarballs of the typings and of each linked typings package, and verifies each against its recorded integrity hash.
3. It extracts only typings, `package.json` and licence texts, and checks the licences.
4. It runs `dart_bindgen` on the extracted typings, and writes `pubspec.yaml`, `README.md`, `CHANGELOG.md` and `LICENSE` next to its output.
5. It makes the archive. Steps 2 to 5 run twice, each time from scratch in a directory of its own, and the two archives must be identical.
6. It reads the archive back and checks its contents, unpacks it as a Dart package, and runs `dart analyze`, dart2js, dart2wasm and the runtime test on that package, so that what is checked is what a user would get.
7. It writes the archive and a `.build.json` record that lists the inputs, the generator, the hashes and the result of each check.

## Config and index

A library has one `library.json`, and `libraries/index.json` maps each npm package to its package name. JSON is used because Node reads it with nothing installed, it has one way to write each value (YAML reads `no` as false and `1.10` as 1.1), and a changed hash shows as one line in a pull request. JSON has no comments, so a note that has to travel with a library goes into its changelog entry. A JSON Schema file for editors was left out so that the format has one definition, the validator in `src/config.ts`. That validator names every field it accepts and treats any other field as an error, which stops a misspelt `jsroot` from being ignored without a word.

The index is an array of `{ npm, name }` entries, not an object keyed by npm name, because `JSON.parse` keeps the last of two equal keys and would hide the duplicate that D-47 says the build must refuse. The build also refuses two npm names that give one package name, a name that the naming rule does not give, an index that is not sorted, a config directory that is not in the index and an index entry without a config.

An exact version is three numbers with an optional prerelease (`3.1.0-beta.0`), never a range and never a tag: ol links geotiff, and the only geotiff version in the range ol declares is the prerelease `3.1.0-beta.0`, which is an exact version with its own integrity hash like any other (BND3-2). Build metadata (`+build`) is refused: npm's tarball URLs do not carry it reliably. A version with a prerelease still gives the package version D-47 defines: its major and minor, and our revision as the patch.

The naming rule needed one reading. D-47 says the npm name is lowercased and every other character becomes `_`, and gives `@codemirror/view` as `bindgen_codemirror_view`. Applied literally the rule would give `bindgen__codemirror_view`, so the leading `@` is dropped first and nothing else is collapsed or trimmed. The rule also gives `bindgen_types_leaflet` for `@types/leaflet`, not `bindgen_leaflet`. Dropping `@types/` would be shorter, but then `@types/x` and `x` could claim one name, and the index would have to refuse one of two real packages.

The package version is the library's major and minor number and `revision` as the patch number. The newest changelog entry has to name that version, so a revision cannot be raised without saying what changed. The runtime library has to be on the same major and minor version as the typings, because a runtime test against another release line would not test those typings.

## Inputs

The tarball URL is built from the package name and version, and the registry's own metadata is not used for anything. Only the bytes count, and they have to match the recorded `sha512` integrity hash. A download is cached under its hash, and a cache entry is verified again on every use. A wrong hash is never retried or cached.

The extraction reads the tarball in memory and writes nothing from it directly. It refuses a path that is absolute, contains `..`, `.`, an empty part or a backslash, any entry that is not a regular file or a directory (so symbolic links, hard links and devices fail the build even when their name looks harmless), a second entry for the same path, a file of more than 64 MiB, an archive of more than 512 MiB or 50,000 entries, and a compression ratio above 1000. A tarball that holds nothing is refused too, because the reader would otherwise treat random bytes as an empty archive. Only `.d.ts`, `.d.mts` and `.d.cts` files, `package.json` and licence files are kept, and a `node_modules` inside the tarball is left out, so that every typings input is recorded in the config and none is found by chance inside another package.

Typings that import other typings need those pinned too. `@types/leaflet` declares a dependency on `@types/geojson` at version `*`, which would resolve to a different package tomorrow, so the config lists `@types/geojson` with its own exact version, integrity hash and licence under `linked`.

## The generator

A released package is built with the published `dart_bindgen`, which the repository pins in `package.json` under an alias such as `"dart_bindgen_2_0_0": "npm:dart_bindgen@2.0.0"` and in `pnpm-lock.yaml`. The lockfile fixes the generator and everything it depends on, which `npm install dart_bindgen@2.0.0` would not: its dependencies are version ranges, and one of them (`ts-morph`) carries the TypeScript compiler that decides what the generator sees. The version in a library's config must be one that is installed this way.

dart_bindgen 2.0.0 is not published yet, so the three configs name it and cannot be built in that mode. `package.json` holds the published 1.1.1 under the alias `dart_bindgen_1_1_1` for one reason: a test runs a real library through this path with it, and shows that the build is marked publishable and passes the release guard. The alias is to be replaced by the 2.0.0 one. For now, `--dev-generator <tarball>` installs the tarball that `npm pack` makes of a local checkout. A build made that way has `publishable: false` in its record with the reason, says so at the top of the package's README, and is refused by `pnpm bindings publishable`, which CI runs twice before anything is attested.

The generator is run through its command line, not its library API. The command line is the one interface every version has, and it is what the README of each package shows, so a reader can run the same command. It runs in an environment of `PATH`, `LC_ALL=C` and `TZ=UTC` only, in a staging directory that holds nothing but the recorded typings under `node_modules/`. Because TypeScript looks for `node_modules/@types` in every parent directory of the working directory, the build refuses to run below a directory that has a `node_modules`. The two builds use directories of different depth and name length, so that a path leaking into the output shows up as a difference. It also checks that the generator wrote only `.dart` files and wrote the library of every entry.

## Linked typings: bundle them

This is the proposed decision for the dependency libraries that dart_bindgen links in (its D-45). The package bundles the bindings that the generator writes for them.

The generator writes the bindings of `@types/geojson` next to those of `@types/leaflet`, and the leaflet library imports them by relative path (`import 'geojson/index.dart'`). A package that depended on a separate `bindgen_types_geojson` instead would need those imports rewritten after generation. Then not every file in `lib/` would be the generator's own output, and the statement that anyone can reproduce a package with a plain npm install would no longer hold. The other way would be a generator option that maps a typings package to a Dart package, which does not exist.

Bundling has costs. A library that several packages link in is copied into each of them, and the copies are different Dart types, so a value of `GeoJsonObject` from one package has to be converted to be used where another package expects its own. The licence of each bundled typings package has to meet the same bar as the main one, and its text goes into `LICENSE` after the main one under a heading, because D-47 allows one licence file per archive. The decision should be revisited if the same linked library turns up in many of the 26 libraries and the conversions become a nuisance.

## The archive

The archive is a tar with the entries sorted by path in byte order, written with the same mode (0644), owner (0:0), no owner names and the same time for every file, and no entries for directories. The time is 1985-10-26T08:15:00Z, the value `npm pack` uses, because 0 is shown as a missing time by some tools. Only the plain tar header is written, so a path that does not fit into it (more than 100 bytes after a split at a slash into at most 155 and 100) is an error and not an extended header. The 10-byte gzip header is written by hand, without a file name or time, and with the operating-system byte fixed at 3, because `gzipSync` writes the byte of the machine it runs on.

The compression is done by `fflate`, a JavaScript library with no dependencies, and not by `node:zlib`. The bytes that zlib writes depend on which zlib it is. On the Leaflet archive's 168,960-byte tar at level 9, Node 24's own copy (version 1.3.2.1-motley) gives 26,398 bytes, the system zlib that Python uses here (version 1.2.12) gives 26,348 bytes, and fflate gives 27,012 bytes. Different streams mean a different SHA-256, so an archive made with `node:zlib` could be rebuilt byte for byte only by someone whose Node was built the same way. fflate's output depends only on its version and the options, and the lockfile pins the version. A test pins the hash of a fixed archive, so a change of the compressor or the writer is noticed, because it would change every archive made afterwards. The record also holds the SHA-256 of the uncompressed tar, which no compressor can change.

Two separate runs of the build on one machine gave the same `.tar.gz` for each of the three libraries. That cannot show that two machines agree, which only a run on the CI runner can show.

## Licences

The allowed licences are exact SPDX identifiers: MIT, ISC, Apache-2.0, BSD-2-Clause and BSD-3-Clause. An expression such as `(MIT OR GPL-3.0)` is refused because the identifier alone does not say which side applies. The check compares three things: the config, the `license` field of npm's `package.json` (a string; the old `licenses` array is refused), and the LICENSE file, which has to contain phrases that every copy of the declared licence contains, and for BSD-2-Clause must not contain the third clause. The phrase check guards against a package whose metadata says MIT while its LICENSE file says something else. It is not legal review. A phrase must not depend on a style the licence itself does not fix: the MIT text is written with `"AS IS"` or `'AS IS'`, and the engine.io packages use the single quotes, so the signature accepts either (BND3-1).

Apache-2.0 asks that the text of a NOTICE file travels with a derived work, and h3-js has one. D-47 allows one licence file in the archive, so the NOTICE text is appended to `LICENSE` under its own heading. If the archive should hold a separate `NOTICE` file, D-47 would need to say so.

## The checks

Each check has its own function that fails with its own name, so a test can show that this check and no other caught an input. `test/toolchain/dart-checks.test.ts` uses inputs that one check rejects and the others accept: an unused import fails only `dart analyze`, an integer literal that JavaScript cannot hold fails only dart2js, and `dart:html` fails only dart2wasm. A library with `external List<int> get values` passes `dart analyze` and fails both compilers, which shows that the compile step applies the JS interop rules that `dart analyze` leaves out, in a library that is only imported and never used. `test/toolchain/build-failures.test.ts` sends 13 broken inputs through the real build and requires that the build fails with the right check and leaves no archive and no record.

`dart analyze` runs with `--fatal-infos --fatal-warnings`, so one info fails it, and with the analyzer's default options, because no `analysis_options.yaml` is in the archive and a user's analyzer sees the same rules. The checks run with Dart 3.13.5 and `package:web` 1.1.2, which are pinned in `.dart-version` and `src/constants.ts`, so a new `web` release cannot change a result on its own. The package itself declares `web: ^1.1.0`, as the dart_bindgen README tells generated libraries to. The three packages also analyze cleanly with `web` 1.1.1, which is what a consumer on an older SDK would get. A build with another Dart version still works and is marked not publishable.

The runtime test runs in headless Chrome and not in Node with jsdom. The library gets a real DOM, and the test needs no jsdom and its many dependencies, each of which would have to be pinned. Chrome runs with a throwaway profile in a temporary directory that is removed afterwards. A missing Chrome fails the build and does not skip the test. The program is also compiled with dart2wasm in the all-libraries check, but it only runs as JavaScript. How the page loads the library, and waits for it, is the next section.

## The runtime page's loading paths

The page used to hold the library's browser build as a classic script written into the page itself, then `oracle.js`, then the compiled Dart program, because Chrome hides the message of an error thrown by a script from another file URL. Of the libraries BND-2 could not offer, five ship their browser build as an ES module or as AMD, which a `file://` page cannot load: Chrome refuses an ES module from a `file://` URL. (highlight.js's ES-module build imports CommonJS files, and @types/google.maps's library is not on npm at all; neither is offered, below.) BND3-3 gave the runtime script a `load` field with three values:

- **classic** (the default): the script is written into the page itself, as before. A page whose scripts are all classic is the page it was before BND3-3, byte for byte.
- **module** (`"load": "module"`): the file is written beside the page and imported from it. A page with a module script is served from a loopback static server on a throwaway port, the one the package repository trial used, and Chrome opens `http://127.0.0.1:<port>/index.html`; nothing leaves the machine. A module whose namespace becomes the global the bindings reach says so with `global`, and several modules can name one global: their namespaces are merged into it in config order, so one global can be built from several packages (@codemirror/view's `CM` is view, state and style-mod merged). A bare specifier inside a module (`import ... from "@codemirror/state"`) resolves through an import map the page writes, in which every module script maps its package name to its served file.
- **amd** (`"load": "amd"`): the package's own loader is loaded from the served directory (`file` names the loader, `dir` the directory that is served whole), given one `require.config` paths entry taken from the first segment of `modules`, and the modules are required. The library's AMD build defines its own global: monaco's `editor.main` defines `monaco`.

The page waits for every load to settle before it runs `oracle.js` and the compiled program, which it holds in `text/plain` elements and runs by appending them as classic scripts, so the order is the library, then the oracle, then the program, as before. A load that fails is an error in the result. A load that never settles is caught by an in-page timeout (30 s of virtual time), which writes its own error and snapshots anyway, and by Chrome's wall-clock timeout: a hung page fails the test, it never skips it. The oracle and the program stay synchronous, as before: the page waits for the loads, not for the programs.

Chrome also runs with `--enable-unsafe-swiftshader`: headless Chrome has no GPU, and maplibre-gl's `Map` needs WebGL2, which SwiftShader provides in software, the same bytes on every machine. A Chrome that does not know the flag ignores it.

One config rule went with these paths. The library's own runtime build has to be on the same major and minor version as the typings, because a runtime test against another release line would prove nothing; a typings package's runtime dependencies have release lines of their own (@codemirror/view 6.44 runs with @codemirror/state 6.7), so that check applies only to the script that is the library itself: its own npm name, or the unscoped name of an `@types` package.

A monaco-editor config also needs `jsRoot: "monaco"` for its `dart:js_interop` output, although the generator repository only required the root for `package:js` output. dart2js resolves a dotted `@JS` name as a property path on the global (`@JS("editor.create")` calls `globalThis.editor.create`), and monaco's runtime defines `monaco`, not `editor`; with the root the generated names are `monaco.editor.create` and the runtime test reaches the real library.

## The package repository

`pnpm bindings index` reads the `.build.json` records and writes `api/packages/<name>` for each package, with every version, its archive URL, its SHA-256 and its pubspec. The pubspec in the index and the one in the archive come from the same object. The index is a function of the records only, so it can be rebuilt from the releases at any time. Two records for one version with different archives are refused.

With Dart 3.13.5 against two local static servers, one on `localhost` for the index and one on `127.0.0.1` at another port for the archives, `dart pub` behaved as follows. It accepted the index files served as `application/octet-stream`, which a static host may do for a file with no extension. It took the archive from the other server, and from a third host that redirected to it, as a GitHub release download does. It stopped with "wrong content-hash" when the archive did not match the hash in the index. It wrote the hash to `pubspec.lock`. When the lock file held a different hash from the archive and the index, `dart pub get --enforce-lockfile` stopped, and a plain `dart pub get` printed a warning and wrote the new hash. The site's deploy should therefore be told to serve the index files with a JSON content type if it can, and the README says to use `--enforce-lockfile` where an install has to be repeatable. These checks are part of `test/toolchain/pub-repository.test.ts`.

## The workflow

`.github/workflows/bindings.yml` has these jobs. `tool` runs the type check, the fast tests and the config validation. `toolchain` runs the tests that need Dart and Chrome. `plan` chooses the libraries: those whose files changed, or all of them when anything under `src/` or a pin changed. `build` runs once per library, with the published generator only, and refuses a record that is not publishable. `reproduce` builds each library again on a second runner and compares the SHA-256 with the first. `release` runs only for a push to `main`, refuses a record that is not publishable again, attests each archive and record with `actions/attest-build-provenance`, and calls `pnpm bindings release`. `index` rebuilds the index from the record of every release and pushes it to a `pub-index` branch, from which the site's deploy takes its `/pub` files.

`pnpm bindings release` is where "never replaced" is kept, and it is covered by tests with a fake `gh`. A tag that exists must hold an archive with the same SHA-256, and is then left alone, so a re-run changes nothing. A different archive fails the run and names the revision as the thing to raise. A new release is made as a draft, filled with the archive and the record, and published afterwards. With the repository setting for immutable releases on, a published release can no longer change.

Every action is pinned to a commit SHA with its version in a comment, and a test checks that. The default token can only read. Only `release` and `index` may write, and nothing from the event reaches a shell command by text substitution, it goes through `env`. The package manager is pinned by hash in `packageManager`, which corepack verifies.

## What only a first run on GitHub can show

- That the workflow file is accepted, including the `fromJSON` matrix and the empty case, which has not been run and is guarded by `if`.
- That the hosted runner's Chrome starts in headless mode with the sandbox switched off, which `BINDINGS_CHROME_NO_SANDBOX` does.
- That `dart-lang/setup-dart` installs the SDK named in `.dart-version`.
- That `actions/attest-build-provenance` signs the archives and records with the permissions given, and that `gh attestation verify` accepts the result.
- That `gh release create --draft`, `gh release edit --draft=false` and the redirect of a real release download work as the scripts and the trial assume. The trial used a local redirect, not GitHub's.
- That a push to the `pub-index` branch works with the job's token, and that the site can deploy from it.
- That a build on the runner gives the same SHA-256 as a build on another machine. Only the same machine has been shown.
- That `dart_bindgen` 2.0.0, once published, builds the libraries the way the local build does.

## What the other libraries taught

The BND-2 round worked through the 23 other real packages of the generator project and offered ten of them. The BND-3 round removed the three build-tool limits that kept eight more out (the licence quote style, the exact prerelease version, the module and AMD runtime page) and offered six of them: socket.io-client, ol, @types/three, pdfjs-dist, @codemirror/view and monaco-editor. What the two rounds showed:

- The runtime page used to load a library's browser build as a classic script and read the answers right after the program runs, so a runtime test had to be synchronous and deterministic. BND3-3 taught the page to load ES modules and AMD builds and to wait for them (the section above); three, pdfjs-dist, @codemirror/view and monaco-editor are offered through those paths. What still cannot be tested: highlight.js, whose npm package holds no browser-executable build (its `es/` build imports the CommonJS `lib/` files, and Chrome runs neither as a module: `The requested module '../lib/index.js' does not provide an export named 'default'`), and @types/google.maps, whose library is not distributed on npm at all.
- Answers must not depend on the clock, the time zone or the machine, and not on state the test's own calls change: howler turns its `autoUnlock` off when a sound is constructed, so the test does not read it.
- The generator routes a module's default export under `--js-root` to `<root>.default`. hls.js's script build defines its global as the class itself, so every call through the `Hls` class would fail at runtime; its package is not offered. The runtime test is what showed this: the typings analyze and compile either way.
- An entry file whose only export is `export default X` or `export = X` writes no library, so a config for konva or @types/jquery would fail the check that the entry library exists. @types/lodash is emptier: its whole API is external module augmentations, which the generator suppresses, so its bindings declare `_` and nothing else.
- chart.js's typings re-export ambiguous names explicitly from one module; the generated entry hides those names instead of showing them from that module, and three of them (`Interaction`, `layouts`, `registry`) bind to `Chart._default`, which the runtime does not have. Its test imports the typings library that declares the `Chart` class.
- The same default-export routing bites ol: its typings declare `View`, `Map`, `layer/Tile` and `source/OSM` as default-export modules, and as entries of their own they bind to `ol.default`, which the browser build does not define; reached through `index.d.ts`'s named re-exports they bind to `ol.View`, `ol.Map` and so on, which it does define. ol's config therefore uses `index.d.ts` as its only entry. The same class is the generator project's I-16 (its brief EXP adds an explicit option for the root's value); `ol.layer.Tile` and `ol.source.OSM` stay unreachable for now: the build defines them under neither name the generator gives.
- A `dart:js_interop` binding reaches the runtime through dotted `@JS` names, which dart2js resolves as property paths on the global. monaco-editor needs `jsRoot: "monaco"` for that output too, although the generator repository only required the root for `package:js` output (the section above).
- ol links geotiff, and the only geotiff version in the range ol declares is a prerelease (3.1.0-beta.0). BND3-2 made the config format take an exact prerelease, so ol is offered; before that it could not be pinned.
- The licence check read MIT text for the phrase `the software is provided "as is"` with double quotes. The socket.io packages write their MIT text with single quotes, which is the same licence. BND3-1 made the signature accept either quote style, so socket.io-client is offered. maplibre-gl is still not offered, for a different reason: its linked typings package @maplibre/maplibre-gl-style-spec declares ISC in its `package.json` while its only licence file is BSD-3-Clause text, so no declaration satisfies the three-way agreement the check requires. Weakening the check is not on the table; the package has to fix its licence, or a decision has to say what the check promises for a package that disagrees with itself.
- Where a library's useful entry is overloaded, the BND-2 tests kept the generated numbered names (`marked_3`, `dayjs_1`, `Howler.volume_1`, and rxjs's `of_4`, `pipe_3`, `subscribe_2` and `map_1`). The generator project's OVL brief (D-57) renamed the overloads distinguished by a string literal; the BND-3 runtime tests avoid numbered calls entirely (a constructor or a single-signature function does the work), and none of the six new libraries needed one.

## Open points

- Decide the licence of this repository, which has none yet, and add the file.
- Create the GitHub repository, turn on immutable releases, and run the workflow once with `workflow_dispatch`.
- Publish dart_bindgen 2.0.0, add its alias to `package.json`, and rebuild every library without `--dev-generator`.
