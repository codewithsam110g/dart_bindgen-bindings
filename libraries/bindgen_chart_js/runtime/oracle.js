// The calls main.dart makes, made directly on the library (the global Chart) in plain JavaScript.
var canvas = document.createElement("canvas");
canvas.width = 240;
canvas.height = 120;
document.body.appendChild(canvas);
var config = {
  type: "line",
  data: {
    labels: ["a", "b", "c"],
    datasets: [{ label: "Temps", data: [10, 20, 30] }],
  },
};
var chart = new Chart(canvas, config);
emit(Chart.version);
emit(chart.config.type);
emit(chart.data.datasets.length);
emit(chart.data.labels.length);
chart.destroy();