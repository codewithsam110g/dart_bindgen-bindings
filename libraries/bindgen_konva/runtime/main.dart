// The generated konva bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global Konva). konva's script build sets the global to the
// Konva object itself, so the bindings are generated with --root-is-default: without it they would
// reach Konva.default, which the build does not define. The entry library (index.dart, whose only
// export is the default) re-exports Konva. oracle.js makes the same calls in plain JavaScript;
// expected.txt holds the answers.
import 'package:bindgen_konva/index.dart';

void main() {
  print(Konva.version);
  print(Konva.isBrowser);
  print(Konva.getAngle(45));
  print(Konva.isDragging());
}
