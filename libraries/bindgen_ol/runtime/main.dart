// The generated ol bindings used by a real Dart program, compiled with dart2js and run in a browser against
// the real library (its global ol). The View, the Feature and the Collection are the library's own objects;
// the answers are their state after the calls. oracle.js makes the same calls in plain JavaScript;
// expected.txt holds the answers.
import 'dart:js_interop';

import 'package:bindgen_ol/View.dart';
import 'package:bindgen_ol/index.dart';

void main() {
  final view = View(ViewOptions(zoom: 3));
  print(view.getZoom());
  final feature = Feature();
  final collection = Collection<Feature>([feature].toJS);
  print(collection.getLength());
  print(VERSION);
  print(getUid(feature).isNotEmpty);
}
