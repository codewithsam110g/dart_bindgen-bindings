// The generated phaser bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global Phaser, declared by the typings without a root).
// oracle.js makes the same calls in plain JavaScript; expected.txt holds the answers. Only pure
// math and the version string are used, so no game, canvas or clock is involved.
import 'package:bindgen_phaser/phaser.dart';

void main() {
  print(VERSION);
  print(DegToRad(180));
  print(Clamp(5, 0, 3));
  print(Between(0, 0, 1, 1));
  print(Distance_Between(0, 0, 3, 4));
  print(Math_Linear(0, 10, 0.5));
  print(Math_Wrap(-1, 0, 5));
}