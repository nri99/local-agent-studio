// Pipes stdin/stdout to Agent Studio on this PC's loopback. WSL starts one of these per incoming
// connection (socat EXEC through WSL interop), so traffic from the WireGuard tunnel reaches the
// app without a Windows firewall rule or admin rights: the TCP connection is made by Windows itself.
import net from 'node:net';

const port = Number(process.argv[2]) || 4778;
const sock = net.connect(port, '127.0.0.1');
process.stdin.pipe(sock);
sock.pipe(process.stdout);
process.stdin.on('end', () => sock.end());
sock.on('close', () => process.exit(0));
sock.on('error', (err) => {
  process.stderr.write(`relay: ${err.message}\n`);
  process.exit(1);
});
