// The calls main.dart makes, made directly on the library (the global monaco) in plain JavaScript.
var container = document.createElement('div');
document.body.appendChild(container);
var editor = monaco.editor.create(container, { value: 'hello monaco', language: 'plaintext' });
emit(editor.getModel().getValue());
emit(editor.getModel().getLineCount());
