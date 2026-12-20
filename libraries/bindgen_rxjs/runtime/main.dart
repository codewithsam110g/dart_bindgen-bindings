// The generated rxjs bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global rxjs). oracle.js makes the same calls in plain
// JavaScript; expected.txt holds the answers. The stream is synchronous (of), so subscribe answers
// before the page is read. rxjs overloads of, pipe, subscribe and map, so their numbered names are
// kept; take has a single signature.
import 'dart:js_interop';

import 'package:bindgen_rxjs/index.dart';

void main() {
  final got = <JSAny?>[];
  void collect(JSAny? value) => got.add(value);
  JSAny? doubleIt(JSAny? value) => ((value as JSNumber).toDartDouble * 2).toJS;
  of_4(1.toJS, 2.toJS, 3.toJS).pipe_3(take(2), map_1(doubleIt.toJS)).subscribe_2(collect.toJS);
  print(got.length);
  print((got[0] as JSNumber).toDartDouble.toInt());
  print((got[1] as JSNumber).toDartDouble.toInt());
}