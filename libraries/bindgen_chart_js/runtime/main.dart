// The generated chart.js bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global Chart). oracle.js makes the same calls in plain
// JavaScript; expected.txt holds the answers. A line chart is constructed on a real canvas and its
// own answers are read back. The program imports the entry library: the typings re-export Chart
// and the types the chart is built from explicitly, and the entry shows them instead of hiding
// them behind the two conflicting star exports.
import 'dart:js_interop';

import 'package:bindgen_chart_js/types.dart';
import 'package:web/web.dart' as web;

void main() {
  final canvas = web.document.createElement("canvas") as web.HTMLCanvasElement;
  canvas.width = 240;
  canvas.height = 120;
  web.document.body!.appendChild(canvas);
  final data = ChartData<JSAny?, JSAny?, JSAny?>(
    labels: ["a", "b", "c"].map<JSAny?>((label) => label.toJS).toList().toJS,
    datasets: [
      {"label": "Temps", "data": [10, 20, 30]}.jsify(),
    ].toJS,
  );
  final config = ChartConfiguration<JSAny?, JSAny?, JSAny?>(type: "line".toJS, data: data);
  final chart = Chart(canvas, config);
  print(Chart.version);
  print(((chart.config as ChartConfiguration<JSAny?, JSAny?, JSAny?>).type as JSString).toDart);
  print(chart.data.datasets.length);
  print(chart.data.labels!.length);
  chart.destroy();
}