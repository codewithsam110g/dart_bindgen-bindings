// The calls main.dart makes, made directly on the library (the global Matter) in plain JavaScript.
var sum = Matter.Vector.add(Matter.Vector.create(3, 4), Matter.Vector.create(1, 2));
emit(sum.x);
emit(sum.y);
emit(Matter.Vector.magnitude(Matter.Vector.create(3, 4)));
emit(Matter.Vector.dot(Matter.Vector.create(1, 2), Matter.Vector.create(3, 4)));

var box = Matter.Bodies.rectangle(100, 200, 80, 40);
emit(box.area);
emit(box.vertices.length);
emit(box.position.x);

var engine = Matter.Engine.create();
var ball = Matter.Bodies.circle(0, 0, 10);
var floor = Matter.Bodies.rectangle(0, 500, 400, 20);
Matter.Body.setStatic(floor, true);
Matter.Composite.add(engine.world, ball);
Matter.Composite.add(engine.world, floor);
for (var step = 0; step < 60; step++) {
  Matter.Engine.update(engine, 1000 / 60);
}
emit(Matter.Composite.allBodies(engine.world).length);
emit(ball.position.y.toFixed(3));
emit(floor.isStatic);
