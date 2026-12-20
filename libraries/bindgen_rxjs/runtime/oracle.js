// The calls main.dart makes, made directly on the library (the global rxjs) in plain JavaScript.
var got = [];
rxjs
  .of(1, 2, 3)
  .pipe(
    rxjs.take(2),
    rxjs.map(function (v) {
      return v * 2;
    }),
  )
  .subscribe(function (v) {
    got.push(v);
  });
emit(got.length);
emit(got[0]);
emit(got[1]);