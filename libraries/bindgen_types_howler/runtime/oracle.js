// The calls main.dart makes, made directly on the library (the globals Howl and Howler) in plain
// JavaScript. The reads that the construction of a sound itself changes (autoUnlock) are not part
// of the test.
emit(Howler.usingWebAudio);
emit(Howler.noAudio);
emit(Howler.codecs("wav"));
var sound = new Howl({ src: "silent.wav", preload: false });
emit(sound.state());
emit(sound.duration());
emit(Howler.volume());