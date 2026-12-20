// The generated howler bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its globals Howl and Howler). oracle.js makes the same calls
// in plain JavaScript; expected.txt holds the answers. Nothing is played: a sound is constructed
// without preloading, so the test needs no audio device and no user gesture. The reads that the
// construction of a sound itself changes (autoUnlock) are not part of the test.
import 'dart:js_interop';

import 'package:bindgen_types_howler/index.dart';

void main() {
  print(Howler.usingWebAudio);
  print(Howler.noAudio);
  print(Howler.codecs("wav"));
  final sound = Howl(HowlOptions(src: "silent.wav".toJS, preload: false.toJS));
  print(sound.state());
  print(sound.duration());
  print(Howler.volume_1());
}