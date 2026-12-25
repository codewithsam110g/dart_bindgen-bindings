# First release

**When:** once, after `dart_bindgen` 2.0.0 is on npm. **Who:** the planner prepares; the steps marked *owner* change public
state and need the owner. Decisions: D-06, D-08, D-11, D-13; generator D-52.

**Prerequisites:** 2.0.0 is on npm (the `next` tag is enough); the gate in [process.md](../process.md) passes on `dev`.

**Steps**

1. On `dev`, replace the alias in `package.json` with `"dart_bindgen_2_0_0": "npm:dart_bindgen@2.0.0"`, keep the test
   that uses the old alias working, and run `pnpm install`.
2. Build every library without `--dev-generator`. Compare each archive's `lib/` with the last development build: a
   difference means the published generator is not the one that was tested, and stops the release.
3. Push `dev`. The workflow builds and tests everything and releases nothing (D-06).
4. *Owner, optional:* turn on immutable releases in the repository settings.
5. *Owner:* merge the pull request from `dev` to `main`. The push releases the packages and writes `pub-index`.

**Verify**

- Every job is green, and `reproduce` agreed on every hash. This is the first time two machines are compared.
- `gh attestation verify <archive> --repo codewithsam110g/dart_bindgen-bindings` accepts a downloaded archive.
- `pub-index` lists 22 packages with GitHub download addresses, and `dart pub get` installs one through that index.

**Undo:** a released version is never replaced. A bad package gets a new revision. An index that points at a bad release is
rebuilt by the next run; until then the site keeps serving its last copy.
