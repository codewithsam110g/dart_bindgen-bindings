// The generated h3-js bindings used by a real Dart program, compiled with dart2js and run in a browser
// against the real library. oracle.js makes the same calls in plain JavaScript; expected.txt holds the answers.
// An H3 index is `string | number[]` in the typings, so it is a JSAny? here and a string crosses with .toJS.
import 'dart:js_interop';

import 'package:bindgen_h3_js/types.dart';

void main() {
  final cell = latLngToCell(37.3615593, -122.0553238, 7);
  print(cell);
  print(getResolution(cell.toJS));
  print(isValidCell(cell.toJS));
  print(isValidCell('not-a-cell'.toJS));
  final center = cellToLatLng(cell.toJS).toDart;
  print(center.length);
  print(center[0].toDartDouble.toStringAsFixed(4));
  print(cellToParent(cell.toJS, 5));
  print(gridDisk(cell.toJS, 1).toDart.length);
  print(gridDistance(cell.toJS, gridDisk(cell.toJS, 2).toDart.last));
  print(cellToBoundary(cell.toJS).toDart.length);
  print(cellToBoundary(cell.toJS, true).toDart.first.toDart.length);
  print(getHexagonAreaAvg(7, km2).toStringAsFixed(3));
  print(isPentagon(cell.toJS));
  print(getBaseCellNumber(cell.toJS));
}
