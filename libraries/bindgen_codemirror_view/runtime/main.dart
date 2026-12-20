// The generated @codemirror/view bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global CM, the ES module builds of view, state and style-mod merged
// into it). The state and the view are the library's own objects; the document is read back through them.
// oracle.js makes the same calls in plain JavaScript; expected.txt holds the answers.
import 'dart:js_interop';

import 'package:bindgen_codemirror_view/index.dart';
import 'package:bindgen_codemirror_view/state/dist/index.dart';
import 'package:web/web.dart' as web;

void main() {
  final state = EditorState.create(EditorStateConfig(doc: 'hello world'.toJS));
  print(state.doc.length);
  final element = web.document.createElement('div') as web.HTMLDivElement;
  web.document.body!.appendChild(element);
  final view = EditorView(EditorViewConfig(state: state, parent: element));
  print(view.state.doc.length);
  view.destroy();
}
