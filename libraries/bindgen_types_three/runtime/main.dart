// The generated three.js bindings used by a real Dart program, compiled with dart2js and run in a browser
// against the real library (its global THREE, the ES module build loaded as a module and assigned to it).
// The scene, the mesh, the geometry and the material are the library's own objects; no canvas and no renderer
// are involved. oracle.js makes the same calls in plain JavaScript; expected.txt holds the answers.
import 'package:bindgen_types_three/index.dart';

void main() {
  final scene = Scene();
  final geometry = BoxGeometry(1, 2, 3);
  final material = MeshBasicMaterial();
  final mesh = Mesh(geometry, material);
  scene.add(mesh);
  print(scene.children.length);
  print(geometry.parameters.width);
  material.color.setHex(0xff0000);
  print(material.color.getHex().toInt().toRadixString(16));
}
