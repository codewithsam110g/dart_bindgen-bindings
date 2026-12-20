// The generated pixi.js bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global PIXI). oracle.js makes the same calls in plain
// JavaScript; expected.txt holds the answers. Geometry objects are constructed and read back, so
// no canvas, renderer or context is needed.
import 'dart:js_interop';

import 'package:bindgen_pixi_js/index.dart';

void main() {
  final rect = Rectangle(0.toJS, 0.toJS, 10.toJS, 20.toJS);
  print(rect.width);
  print(rect.height);
  print(rect.right);
  final p = Point(3, 4);
  print(p.x);
  print(p.y);
  print(p.equals(Point(3, 4)));
  print(p.clone().y);
}