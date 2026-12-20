// The calls main.dart makes, made directly on the library (the global ol) in plain JavaScript.
var view = new ol.View({ zoom: 3 });
var feature = new ol.Feature();
var collection = new ol.Collection([feature]);
[
  view.getZoom(),
  collection.getLength(),
  ol.VERSION,
  ol.getUid(feature).length > 0,
].forEach(emit);
