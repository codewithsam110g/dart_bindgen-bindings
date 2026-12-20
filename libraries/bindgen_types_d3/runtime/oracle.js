// The calls main.dart makes, made directly on the library (the global d3) in plain JavaScript.
emit(d3.version);
emit(d3.format(".2f")(3.14159));
emit(d3.format("+d")(42));
var t = d3.ticks(0, 100, 5);
emit(t.length);
emit(t[3]);