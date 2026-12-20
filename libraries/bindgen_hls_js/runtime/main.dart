// The generated hls.js bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global Hls). hls.js's script build sets the global to the
// Hls class itself, so the bindings are generated with --root-is-default: without it they would
// call Hls.default, which the build does not define, and these calls would fail at runtime.
// oracle.js makes the same calls in plain JavaScript; expected.txt holds the answers. The statics
// of the main class are called: they are what a wrong root binding fails on.
import 'package:bindgen_hls_js/hls.dart';

void main() {
  print(Hls.isSupported());
  print(Hls.isMSESupported());
}
