// The calls main.dart makes, made directly on the library (the global marked) in plain JavaScript.
emit(marked.Lexer.lex("# hello").length);
emit(marked.Lexer.lexInline("**bold**").length);
var instance = new marked.Marked();
emit(instance.lexer("# hello\n\nworld").length);
emit(instance.parse("# hello").trim());
emit(instance.parseInline("**b** and *i*").trim());
emit(marked.marked("# hi").trim());