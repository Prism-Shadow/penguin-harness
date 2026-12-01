/**
 * Best-effort live status. Penguin keeps running/idle in memory, so the disk read is `idle`
 * unless this lookup can ask the local server. Every failure, including a missing token, is
 * `idle`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SessionStatus } from "@prismshadow/rsi-protocol";

export interface StatusOverlayOptions {
  penguinDataDir: string;
  serverUrl: string;
  sessionId: string;
  timeoutMs?: number;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

export async function lookupSessionStatus(options: StatusOverlayOptions): Promise<SessionStatus> {
  let token = "";
  try {
    token = readFileSync(path.join(options.penguinDataDir, "api-token"), "utf8").trim();
  } catch {
    return "idle";
  }
  if (token === "") return "idle";
  const base = options.serverUrl.replace(/\/+$/, "");
  const url = `${base}/api/sessions/${encodeURIComponent(options.sessionId)}`;
  try {
    const response = await (options.fetch ?? fetch)(url, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(options.timeoutMs ?? 500),
    });
    if (!response.ok) return "idle";
    const body = (await response.json()) as unknown;
    return statusOf(body);
  } catch {
    return "idle";
  }
}

function statusOf(body: unknown): SessionStatus {
  if (typeof body !== "object" || body === null) return "idle";
  const session = (body as { session?: unknown }).session;
  if (typeof session !== "object" || session === null) return "idle";
  const status = (session as { status?: unknown }).status;
  if (status === "idle") return "idle";
  if (status === "running" || status === "compacting") return "running";
  if (status === "completed" || status === "interrupted") return status;
  return "idle";
}
