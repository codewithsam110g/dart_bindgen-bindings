// The calls main.dart makes, made directly on the library (the global PIXI) in plain JavaScript.
var rect = new PIXI.Rectangle(0, 0, 10, 20);
emit(rect.width);
emit(rect.height);
emit(rect.right);
var p = new PIXI.Point(3, 4);
emit(p.x);
emit(p.y);
emit(p.equals(new PIXI.Point(3, 4)));
emit(p.clone().y);