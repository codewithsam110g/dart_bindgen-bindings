// The generated pdf.js bindings used by a real Dart program, compiled with dart2js and run in a browser
// against the real library (its global pdfjsLib, the ES module build loaded as a module and assigned to it).
// These are the library's own constants and pure functions; no document is parsed, so no worker is involved.
// oracle.js makes the same calls in plain JavaScript; expected.txt holds the answers.
import 'dart:js_interop';

import 'package:bindgen_pdfjs_dist/pdf.dart';

void main() {
  print(version);
  print(getPdfFilenameFromUrl('https://example.com/docs/report.pdf?download=1', 'default.pdf'));
  print(getPdfFilenameFromUrl('https://example.com/docs/nope?download=1', 'default.pdf'));
  print(isDataScheme('data:application/pdf;base64,JVBERi0='.toJS));
  print(isDataScheme('https://example.com/a.pdf'.toJS));
  print(isPdfFile('something.PDF'.toJS));
  print(isPdfFile('something.txt'.toJS));
}
