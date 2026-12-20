// The generated dayjs bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global dayjs). oracle.js makes the same calls in plain
// JavaScript; expected.txt holds the answers. Constructing from a date string is the library's
// overloaded entry, kept as its numbered name dayjs_1; every answer is timezone-independent.
import 'dart:js_interop';

import 'package:bindgen_dayjs/index.dart';

void main() {
  final d = dayjs_1("2026-01-15T10:30:00".toJS);
  print(d.format("YYYY-MM-DD"));
  print(d.format("dddd"));
  print(d.isValid());
  print(d.add(7, "day".toJS).format("YYYY-MM-DD"));
  print(d.diff(dayjs_1("2026-01-01T10:30:00".toJS), "day".toJS));
  print(isDayjs(d));
  print(locale());
}