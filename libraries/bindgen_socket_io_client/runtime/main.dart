// The generated socket.io-client bindings used by a real Dart program, compiled with dart2js and run in a
// browser against the real library (its global io). The Manager and the Socket are the library's own objects,
// built without connecting: no server is involved, and the answers are the state a fresh socket has.
// oracle.js makes the same calls in plain JavaScript; expected.txt holds the answers.
import 'package:bindgen_socket_io_client/manager.dart';
import 'package:bindgen_socket_io_client/socket.dart';

void main() {
  final manager = Manager(
    ManagerOptions(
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
      parser: null,
    ),
  );
  final socket = Socket(manager, '/realtime');
  print(socket.connected);
  print(socket.io.opts.path);
  print(manager.opts.autoConnect);
}
