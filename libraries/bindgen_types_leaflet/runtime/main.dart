// The generated Leaflet bindings used by a real Dart program, compiled with dart2js and run in a browser
// against the real library (its global L). oracle.js makes the same calls in plain JavaScript; expected.txt
// holds the answers. Overloaded functions get a numbered Dart name (latLng_1, point_1, bounds_1).
import 'package:bindgen_types_leaflet/index.dart';

void main() {
  final paris = LatLng(48.8566, 2.3522);
  final london = latLng_1(51.5074, -0.1278);
  print(paris.lat);
  print((paris.distanceTo(london) / 1000).round());
  print(paris.equals(LatLng(48.8566, 2.3522)));
  final p = point_1(3, 4);
  print(p.add(Point(1, 1)).x);
  print(p.distanceTo(Point(0, 0)));
  final b = bounds_1(Point(0, 0), Point(10, 10));
  print(b.contains(Point(5, 5)));
  final projected = EPSG3857.project(paris);
  print(projected.x.round());
  final ll = latLngBounds_1(LatLng(0, 0), LatLng(10, 10));
  print(ll.getCenter().lat);
  print(ll.contains(LatLng(5, 5)));
}
