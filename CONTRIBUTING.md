# Contributing

A library is added or updated by a pull request that changes its config and its runtime test. Nobody edits generated Dart, because a package is built only from the recorded inputs and a hand-made change would not survive the next build.

## Add a library

1. Check the licence of the typings. The build accepts MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0 and ISC, which are the licences the dart_bindgen project allows for bindings (decision D-47 in its repository). Each of them requires that its text is included with copies of the work, and the package carries that text in its `LICENSE` file. A package under any other licence cannot be added.
2. Find the typings: the `types` file in the library's own npm package, or the `@types/<name>` package. The version of that package sets the major and minor number of the bindings package.
3. Look up the exact version and the integrity hash of every npm package the build reads, with `npm view <package>@<version> dist.integrity`. An exact version is three numbers with an optional prerelease (`3.1.0-beta.0`); a range or a tag is refused. There are up to three kinds. The typings package is one. Each package the typings import is another, because for example `@types/leaflet` accepts any version of `@types/geojson` and the build has to use one. The last is the library's browser build, which the runtime test loads, on the same major and minor version as the typings. The browser build can be a classic script (the default), an ES module (`"load": "module"`), or an AMD build (`"load": "amd"`, with the loader's file, the directory it serves and the module IDs to load); a CommonJS build cannot be tested, because a browser runs neither. Look at the package's files before starting.
4. Copy an existing `libraries/<name>/library.json`, where `<name>` is the package name that the rule in the README gives, and fill in the versions and hashes. The build reads each field and rejects any it does not know. The `generator` block names the dart_bindgen version, and `jsRoot` is the global that the library's script build defines, for libraries whose typings are modules. A runtime script's `load` field picks its loading path, `global` names the global an ES module's namespace is merged into (several modules can build one global), and an AMD script gives `dir` and `modules`. The changelog needs an entry for the version of the package, so that the file says what changed.
5. Write the runtime test in `libraries/<name>/runtime/`. `main.dart` calls the bindings and prints one answer per line. `oracle.js` makes the same calls in plain JavaScript and reports each answer with `emit(...)`. `expected.txt` holds the answers. The three have to agree line by line, so work the answers out in plain JavaScript first and check that they do not change between runs. The answers have to be the same on every machine and in every run: no reading of the clock, no answer that depends on the time zone, and no read of state that making the calls itself changes. The test should call enough of the library to show that the bindings reach the real code, not only that they compile. The page loads a module or AMD build and waits for it before `oracle.js` and `main.dart` run; the two still run synchronously, so their calls must be synchronous too, and a load that never settles fails the test on the page's timeout.
6. Add the library to `libraries/index.json`, in order of the npm name. The build refuses a duplicate, including two npm names that give the same package name.
7. Run `pnpm validate`, then `pnpm bindings build <name>`. The build tells you which check failed and why. While dart_bindgen 2.0.0 is not released, add `--dev-generator` with the tarball of a local build, and the result is marked as a development build.
8. Open the pull request. CI builds every changed library, builds it again on a second runner and compares the two, and runs the tests that need Dart and Chrome.

A reviewer checks the hashes against `npm view`, the licence file, and whether the runtime test exercises the typings in a way that matters. The reviewer does not need to read generated Dart.

## Update a library

Change the version and the integrity hash, and set `revision` to 0 when the major or minor number of the library moved. When only a patch version of the library changed, or when the same library version needs new bindings because the generator or the config changed, raise `revision` by one. In both cases add a changelog entry for the new package version. A released version is never replaced, and CI fails a build whose archive differs from an existing release of the same version.

## Before you open the pull request

- Run `pnpm typecheck`, `pnpm test` and `pnpm validate`.
- Run `pnpm bindings build <name>` for each library you changed and read its output to the end.
