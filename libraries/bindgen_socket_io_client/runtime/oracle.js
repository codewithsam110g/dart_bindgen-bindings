// The calls main.dart makes, made directly on the library (the global io) in plain JavaScript.
var manager = new io.Manager({
  forceNew: true,
  multiplex: false,
  path: '/socket.io',
  reconnection: false,
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  randomizationFactor: 0.5,
  timeout: 20000,
  autoConnect: false,
});
var socket = new io.Socket(manager, '/realtime');
[
  socket.connected,
  socket.io.opts.path,
  manager.opts.autoConnect,
].forEach(emit);
