// The calls main.dart makes, made directly on the library (the global THREE) in plain JavaScript.
var scene = new THREE.Scene();
var geometry = new THREE.BoxGeometry(1, 2, 3);
var material = new THREE.MeshBasicMaterial();
var mesh = new THREE.Mesh(geometry, material);
scene.add(mesh);
material.color.setHex(0xff0000);
[
  scene.children.length,
  geometry.parameters.width,
  material.color.getHex().toString(16),
].forEach(emit);
