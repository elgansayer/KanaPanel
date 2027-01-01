import { once } from 'node:events';
import { createServer } from 'node:net';

/** Ask the OS for a test port so parallel checkouts do not all choose the same application address. */
export async function ephemeralTestPort() {
  const reservation = createServer();
  const listening = once(reservation, 'listening');
  reservation.listen(0, '127.0.0.1');
  await listening;
  const { port } = reservation.address();
  const closed = once(reservation, 'close');
  reservation.close();
  await closed;
  return port;
}

/** A health response alone may be from a different process if the child had a bind error. */
export async function startedTestServer(site, port, child, output) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const log = output();
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`The test server exited:\n${log}`);
    if (log.includes(`KanaPanel server running at http://0.0.0.0:${port}`) &&
        await fetch(`${site}/api/health`).then((response) => response.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The test server did not start:\n${output()}`);
}
