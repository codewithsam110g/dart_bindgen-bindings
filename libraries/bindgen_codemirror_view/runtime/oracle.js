// The calls main.dart makes, made directly on the library (the global CM) in plain JavaScript.
var state = CM.EditorState.create({ doc: 'hello world' });
emit(state.doc.length);
var element = document.createElement('div');
document.body.appendChild(element);
var view = new CM.EditorView({ state: state, parent: element });
emit(view.state.doc.length);
view.destroy();
