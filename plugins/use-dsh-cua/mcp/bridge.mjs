// This process belongs to a single Agent's MCP connection. Only JSON-RPC goes to stdout.
import { promptDecision } from "./consent.mjs";
import { launchDsh, cleanupDsh } from "./launch.mjs";
import { bridge } from "./transport.mjs";

const shutdown = new AbortController();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.once(signal, () => shutdown.abort());
}

try {
  await bridge({
    child: launchDsh(),
    promptDecision,
    input: process.stdin,
    output: process.stdout,
    signal: shutdown.signal,
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  cleanupDsh();
}
