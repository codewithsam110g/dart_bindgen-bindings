// The calls main.dart makes, made directly on the library (the global Phaser) in plain JavaScript.
emit(Phaser.VERSION);
emit(Phaser.Math.DegToRad(180));
emit(Phaser.Math.Clamp(5, 0, 3));
emit(Phaser.Math.Angle.Between(0, 0, 1, 1));
emit(Phaser.Math.Distance.Between(0, 0, 3, 4));
emit(Phaser.Math.Linear(0, 10, 0.5));
emit(Phaser.Math.Wrap(-1, 0, 5));