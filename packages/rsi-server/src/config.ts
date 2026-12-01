import os from "node:os";
import path from "node:path";

export interface RsiServerConfig {
  host: string;
  port: number;
  dataDir: string;
  /** Set when `RSI_ADMIN_TOKEN` or `opts.adminToken` supplies the token. Absent means load or create the file. */
  adminToken?: string;
}

export interface RsiServerOptions {
  host?: string;
  port?: number;
  dataDir?: string;
  adminToken?: string;
}

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 7373;

function envString(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
}

function parsePort(raw: string | number, label: string): number {
  const port = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`${label} must be an integer from 0 to 65535.`);
  }
  return port;
}

/** Options win over the environment, and the environment wins over the defaults. */
export function resolveConfig(opts: RsiServerOptions = {}): RsiServerConfig {
  const host = opts.host ?? envString("RSI_SERVER_HOST") ?? DEFAULT_HOST;
  const port = parsePort(
    opts.port ?? envString("RSI_SERVER_PORT") ?? DEFAULT_PORT,
    opts.port !== undefined ? "port" : "RSI_SERVER_PORT",
  );
  const dataDir = path.resolve(
    opts.dataDir ??
      envString("RSI_SERVER_HOME") ??
      path.join(os.homedir(), ".penguin", "rsi-server"),
  );
  const adminToken = opts.adminToken ?? envString("RSI_ADMIN_TOKEN");
  return { host, port, dataDir, ...(adminToken !== undefined ? { adminToken } : {}) };
}
