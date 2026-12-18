/** Waits until a TCP port on localhost (IPv4 or IPv6) accepts connections (max 60s). */
import net from 'node:net';

const port = Number(process.argv[2] ?? 5432);
const deadline = Date.now() + 60_000;

let attempt = 0;

function tryConnect() {
  const host = attempt++ % 2 === 0 ? '127.0.0.1' : '::1';
  const socket = net.connect({ port, host });
  socket.once('connect', () => {
    socket.end();
    // Give the server a moment to finish start-up after the port opens.
    setTimeout(() => process.exit(0), 1000);
  });
  socket.once('error', () => {
    socket.destroy();
    if (Date.now() > deadline) {
      console.error(`Port ${port} did not open within 60s`);
      process.exit(1);
    }
    setTimeout(tryConnect, 250);
  });
}

tryConnect();
