// The calls main.dart makes, made directly on the library (the global Cesium) in plain JavaScript.
var a = new Cesium.Cartesian3(1, 2, 3);
var b = new Cesium.Cartesian3(4, 5, 6);
emit(a.x);
emit(Cesium.Cartesian3.distance(a, b));
emit(Cesium.Cartesian3.magnitude(a));
var jd = Cesium.JulianDate.fromIso8601("2026-01-15T10:30:00Z");
emit(jd.dayNumber.toFixed(5));
emit(jd.secondsOfDay.toFixed(5));
emit(Cesium.JulianDate.toIso8601(jd, 0));
emit(Cesium.JulianDate.daysDifference(jd, Cesium.JulianDate.fromIso8601("2026-01-01T10:30:00Z")).toFixed(5));