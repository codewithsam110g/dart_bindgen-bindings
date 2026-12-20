// The generated d3 bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global d3). oracle.js makes the same calls in plain
// JavaScript; expected.txt holds the answers. Only single-signature functions are used, so no
// numbered overload name is kept: the version, two formatters (called through JSFunction), and
// ticks (whose array is checked).
import 'dart:js_interop';

import 'package:bindgen_types_d3/index.dart';

void main() {
  print(version);
  print((format(".2f").callAsFunction(null, 3.14159.toJS) as JSString).toDart);
  print((format("+d").callAsFunction(null, 42.toJS) as JSString).toDart);
  final t = ticks(0, 100, 5);
  print(t.length);
  print(t[3].toDartDouble.toInt());
}