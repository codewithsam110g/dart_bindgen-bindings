// The generated marked bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global `marked`). oracle.js makes the same calls in plain
// JavaScript; expected.txt holds the answers. The typed HTML paths return union typedefs
// (JSAny?), so the parse answers go through callMethod on the instance the bindings constructed,
// and both sides trim the trailing newline marked puts after a block.
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:bindgen_marked/marked.dart';

void main() {
  print(Lexer.lex("# hello").length);
  print(Lexer.lexInline("**bold**").length);
  final instance = Marked();
  print(instance.lexer("# hello\n\nworld").length);
  print(instance.callMethod<JSString>("parse".toJS, "# hello".toJS).toDart.trim());
  print(instance.callMethod<JSString>("parseInline".toJS, "**b** and *i*".toJS).toDart.trim());
  print((marked_3("# hi") as JSString).toDart.trim());
}