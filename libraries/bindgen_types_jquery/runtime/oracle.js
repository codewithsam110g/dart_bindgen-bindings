// The calls main.dart makes, made directly on the library (the global jQuery) in plain JavaScript.
emit(jQuery.fn.jquery);
var body = document.body;
var child = document.createElement("div");
body.appendChild(child);
emit(jQuery.contains(body, child));
emit(jQuery.contains(child, body));
