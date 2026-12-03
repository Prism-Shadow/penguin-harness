import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "./config.js";
import {
  adminTokenPath,
  isServerLockLive,
  loadOrCreateAdminToken,
  readServerLock,
} from "./lock.js";
import { startRsiServer } from "./server.js";

export interface CliIo {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

const consoleIo: CliIo = {
  stdout: (line) => console.log(line),
  stderr: (line) => console.error(line),
};

function flag(flags: Map<string, string>, name: string): string | undefined {
  return flags.get(name);
}

function parseArgs(argv: string[]): { command: string; flags: Map<string, string> } {
  const [command = "", ...rest] = argv;
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (!arg.startsWith("--")) throw new Error(`unexpected argument ${arg}`);
    const eq = arg.indexOf("=");
    const name = (eq === -1 ? arg.slice(2) : arg.slice(2, eq)).trim();
    const value = eq === -1 ? rest[++i] : arg.slice(eq + 1);
    if (name === "" || value === undefined || value.startsWith("--")) {
      throw new Error(`missing value for --${name || arg}`);
    }
    flags.set(name, value);
  }
  return { command, flags };
}

function dataDirOf(flags: Map<string, string>): string | undefined {
  return flag(flags, "data-dir");
}

function usage(): string {
  return [
    "usage: penguin-rsi-server <command> [options]",
    "  serve  [--host <host>] [--port <port>] [--data-dir <dir>] [--experiment-drivers <module>]",
    "  status [--data-dir <dir>]",
    "  token  [--data-dir <dir>]",
  ].join("\n");
}

export async function runCli(argv: string[], io: CliIo = consoleIo): Promise<number> {
  let parsed: { command: string; flags: Map<string, string> };
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    io.stderr(err instanceof Error ? err.message : String(err));
    io.stderr(usage());
    return 1;
  }
  const { command, flags } = parsed;
  if (command === "serve") {
    const portText = flag(flags, "port");
    const started = await startRsiServer({
      ...(flag(flags, "host") !== undefined ? { host: flag(flags, "host") } : {}),
      ...(portText !== undefined ? { port: Number(portText) } : {}),
      ...(dataDirOf(flags) !== undefined ? { dataDir: dataDirOf(flags) } : {}),
      ...(flag(flags, "experiment-drivers") !== undefined
        ? { experimentDriversModule: flag(flags, "experiment-drivers") }
        : {}),
    });
    io.stdout(`listening ${started.url}`);
    io.stdout(`data ${started.dataDir}`);
    io.stdout(`admin-token ${adminTokenPath(started.dataDir)}`);
    await new Promise<void>((resolve) => {
      const stop = () => {
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
        resolve();
      };
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
    });
    await started.close();
    return 0;
  }
  if (command === "status") {
    const dataDir = resolveConfig(
      dataDirOf(flags) !== undefined ? { dataDir: dataDirOf(flags) } : {},
    ).dataDir;
    const lock = readServerLock(dataDir);
    if (!isServerLockLive(lock)) {
      io.stdout(JSON.stringify({ running: false, stale: lock !== null }));
      return 1;
    }
    io.stdout(
      JSON.stringify({
        running: true,
        pid: lock.pid,
        host: lock.host,
        port: lock.port,
        startedAt: lock.startedAt,
        dataDir,
      }),
    );
    return 0;
  }
  if (command === "token") {
    const dataDir = resolveConfig(
      dataDirOf(flags) !== undefined ? { dataDir: dataDirOf(flags) } : {},
    ).dataDir;
    io.stdout(loadOrCreateAdminToken(dataDir, process.env.RSI_ADMIN_TOKEN));
    return 0;
  }
  io.stderr(usage());
  return 1;
}

function invokedDirectly(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(entry);
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  runCli(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
