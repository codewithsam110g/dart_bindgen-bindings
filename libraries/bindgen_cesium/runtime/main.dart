// The generated cesium bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global Cesium). oracle.js makes the same calls in plain
// JavaScript; expected.txt holds the answers. Only pure math and calendar values are used, so the
// answers do not depend on a viewer, imagery or the clock.
import 'package:bindgen_cesium/Cesium.dart';

void main() {
  final a = Cartesian3(1, 2, 3);
  final b = Cartesian3(4, 5, 6);
  print(a.x);
  print(Cartesian3.distance(a, b));
  print(Cartesian3.magnitude(a));
  final jd = JulianDate.fromIso8601("2026-01-15T10:30:00Z");
  print(jd.dayNumber.toStringAsFixed(5));
  print(jd.secondsOfDay.toStringAsFixed(5));
  print(JulianDate.toIso8601(jd, 0));
  print(JulianDate.daysDifference(jd, JulianDate.fromIso8601("2026-01-01T10:30:00Z")).toStringAsFixed(5));
}