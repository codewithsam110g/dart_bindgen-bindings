// The generated tone bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global Tone). oracle.js makes the same calls in plain
// JavaScript; expected.txt holds the answers. Only the pure type conversions are used (Midi,
// Frequency and Time need no audio device and no context), so the answers are the library's own
// at the default tempo.
import 'dart:js_interop';

import 'package:bindgen_tone/index.dart';

void main() {
  print(Midi(60.toJS).toFrequency());
  print(Frequency("A4".toJS).toSeconds());
  print(Time("4n".toJS).toSeconds());
  print(Time("8n".toJS).toSeconds());
}