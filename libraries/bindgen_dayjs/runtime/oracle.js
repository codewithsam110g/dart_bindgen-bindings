// The calls main.dart makes, made directly on the library (the global dayjs) in plain JavaScript.
var d = dayjs("2026-01-15T10:30:00");
emit(d.format("YYYY-MM-DD"));
emit(d.format("dddd"));
emit(d.isValid());
emit(d.add(7, "day").format("YYYY-MM-DD"));
emit(d.diff(dayjs("2026-01-01T10:30:00"), "day"));
emit(dayjs.isDayjs(d));
emit(dayjs.locale());