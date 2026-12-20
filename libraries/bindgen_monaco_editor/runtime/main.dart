// The generated monaco-editor bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global monaco, the AMD build loaded with the package's own loader).
// The editor is the library's own object; its value and its model are read back through it. oracle.js makes
// the same calls in plain JavaScript; expected.txt holds the answers.
import 'package:bindgen_monaco_editor/monaco.dart';
import 'package:web/web.dart' as web;

void main() {
  final container = web.document.createElement('div') as web.HTMLDivElement;
  web.document.body!.appendChild(container);
  final editor = editor_create(container, IStandaloneEditorConstructionOptions(value: 'hello monaco', language: 'plaintext'));
  print(editor.getModel()!.getValue());
  print(editor.getModel()!.getLineCount());
}
