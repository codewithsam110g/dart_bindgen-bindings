/** The public repository that will hold this code (D-47). It does not exist yet (D-52). */
export const REPOSITORY = "codewithsam110g/dart_bindgen-bindings";
export const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;

/** Where the site serves the `dart pub` index (D-47, D-52). */
export const PUB_INDEX_URL = "https://dart-bindgen.ssrk.dev/pub";

/**
 * What a bindings package declares it needs. `package:web` is what the generator's `dart:js_interop` output
 * imports; `^1.1.0` is the constraint the generator's own documentation gives for generated libraries.
 */
export const PACKAGE_SDK = ">=3.4.0 <4.0.0";
export const PACKAGE_WEB = "^1.1.0";

/**
 * The exact Dart SDK and `package:web` the checks run with (the generator's own gate pins the same pair). The
 * checks use these so that a new `web` release on pub.dev cannot change a result by itself; the number goes up
 * together with `.dart-version`.
 */
export const CHECK_DART_SDK = "3.13.5";
export const CHECK_WEB_VERSION = "1.1.2";
