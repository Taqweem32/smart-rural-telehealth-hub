// Phase 9: graceful shutdown. Docker (and most process managers) stop a
// container with SIGTERM and kill it a few seconds later. On the signal the
// server stops taking new connections, lets running requests finish, closes
// the meeting sockets and the database connection, then exits. If that takes
// longer than `timeoutMs`, it exits anyway with a failure code.

export const defaultShutdownTimeoutMs = 10000;

export const shutdownTimeoutMs = (env = process.env) => {
  const value = Number(env.SHUTDOWN_TIMEOUT_MS);
  return Number.isInteger(value) && value >= 1000 && value <= 60000 ? value : defaultShutdownTimeoutMs;
};

const closeServer = (server) =>
  new Promise((resolve) => {
    if (!server?.listening) return resolve();
    server.close(() => resolve());
    // Idle keep-alive connections would otherwise hold close() open.
    server.closeIdleConnections?.();
  });

// Returns shutdown(signal). Calling it again while it runs does nothing.
export const createShutdown = ({
  server,
  io,
  database,
  timers = [],
  timeoutMs = defaultShutdownTimeoutMs,
  exit = (code) => process.exit(code),
  log = console,
}) => {
  let running = null;
  return (signal) => {
    if (running) return running;
    log.log(`${signal} received: shutting down`);
    const force = setTimeout(() => {
      log.error(`Shutdown took longer than ${timeoutMs} ms; exiting`);
      exit(1);
    }, timeoutMs);
    force.unref?.();
    running = (async () => {
      try {
        for (const timer of timers) if (timer) clearInterval(timer);
        // io.close() also closes the HTTP server it is attached to; closing
        // the server first lets running requests finish.
        await closeServer(server);
        if (io) await new Promise((resolve) => io.close(() => resolve()));
        if (database) await database.close();
        clearTimeout(force);
        log.log("Shutdown complete");
        exit(0);
      } catch (error) {
        clearTimeout(force);
        log.error("Shutdown failed:", error?.message || error);
        exit(1);
      }
    })();
    return running;
  };
};
