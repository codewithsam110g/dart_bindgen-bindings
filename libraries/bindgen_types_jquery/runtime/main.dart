// The generated @types/jquery bindings used by a real Dart program, compiled with dart2js and run
// in a browser against the real jquery build (its globals jQuery and $). The typings' entry says
// `export = jQuery`, and jQuery is declared in the files the entry references; the generator
// resolves it the way the TypeScript checker does and the entry library (index.dart) re-exports
// it. oracle.js makes the same calls in plain JavaScript; expected.txt holds the answers.
import 'package:bindgen_types_jquery/index.dart';
import 'package:web/web.dart' as web;

void main() {
  print(jQuery.fn.jquery);
  final body = web.document.body!;
  final child = web.document.createElement("div") as web.HTMLDivElement;
  body.appendChild(child);
  print(jQuery.contains(body, child));
  print(jQuery.contains(child, body));
}
