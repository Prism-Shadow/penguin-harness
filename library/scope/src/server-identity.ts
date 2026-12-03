/** Persists the data root 48-bit Base58 serverId at <root>/server-id (PRFC-0029). */
import fs from "node:fs";
import path from "node:path";
import { Interface } from "@prismshadow/penguin-core/kernel";
import { encodeServerId, generateServerId, isValidServerIdText } from "./server-id.js";

export function serverIdPath(root: string): string {
  return path.join(root, "server-id");
}

function parseStoredServerId(raw: string): string | null {
  const id = (raw.split("\n", 1)[0] ?? "").trim();
  return isValidServerIdText(id) ? id : null;
}

function mintServerId(root: string): string | null {
  const id = encodeServerId(generateServerId());
  try {
    fs.mkdirSync(root, { recursive: true });
    const target = serverIdPath(root);
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${id}\n`);
    fs.renameSync(tmp, target);
    return id;
  } catch {
    return null;
  }
}

export function readStoredServerId(root: string): string | null {
  try {
    return parseStoredServerId(fs.readFileSync(serverIdPath(root), "utf8"));
  } catch {
    return null;
  }
}

export function ensureServerId(root: string): string | null {
  let raw: string;
  try {
    raw = fs.readFileSync(serverIdPath(root), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") return null;
    return mintServerId(root);
  }
  return parseStoredServerId(raw) ?? mintServerId(root);
}

@Interface()
export abstract class ServerIdentity {
  abstract readonly serverId: string;
}

@Interface()
export abstract class ServerDataRoot {
  abstract readonly root: string;
}
