// The generated matter-js bindings used by a real Dart program, compiled with dart2js and run in a browser
// against the real library (its global Matter). oracle.js makes the same calls in plain JavaScript;
// expected.txt holds the answers. The physics is deterministic, so a ball that falls for sixty steps lands
// on the same number every time.
import 'package:bindgen_types_matter_js/index.dart';

void main() {
  final sum = Vector.add(Vector.create(3, 4), Vector.create(1, 2));
  print(sum.x);
  print(sum.y);
  print(Vector.magnitude(Vector.create(3, 4)));
  print(Vector.dot(Vector.create(1, 2), Vector.create(3, 4)));

  final box = Bodies.rectangle(100, 200, 80, 40);
  print(box.area);
  print(box.vertices.length);
  print(box.position.x);

  final engine = Engine.create();
  final ball = Bodies.circle(0, 0, 10);
  final floor = Bodies.rectangle(0, 500, 400, 20);
  Body.setStatic(floor, true);
  Composite.add(engine.world, ball);
  Composite.add(engine.world, floor);
  for (var step = 0; step < 60; step++) {
    Engine.update(engine, 1000 / 60);
  }
  print(Composite.allBodies(engine.world).length);
  print(ball.position.y.toStringAsFixed(3));
  print(floor.isStatic);
}
