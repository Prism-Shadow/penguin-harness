/**
 * A client for one machine's own API, dialled through the connection this side holds. Every piece
 * of work this server does ON a machine goes through here — the hot update, the config sync.
 *
 * node:http rather than fetch: the Host header has to be the canonical app host
 * (`localhost:<port>`) while the connection goes to 127.0.0.1, and fetch ignores an explicit
 * host header. On a loopback bind the App answers on ONE loopback name and serves previews
 * on the other (app.ts's canonical-host guard), so a request addressed to `127.0.0.1` is
 * refused as a preview-host call to /api.
 */
import http from "node:http";
import { Interface } from "@prismshadow/penguin-core/kernel";

/** One answer from a machine's server, read whole.
 */
export interface MachineAnswer {
  status: number;
  text: string;
  /**
   * The seconds its `retry-after` header asks the caller to wait before asking again, when it
   * sent one. A server still starting sends it with its 503 (hmr/starting.ts); one whose
   * platform cannot boot does not, which is how the two are told apart (starting-wait.ts).
   */
  retryAfter?: number;
}

/** The machine's own API, reached through its tunnel as an authenticated caller. */
@Interface()
export abstract class MachineApi {
  abstract request(
    method: "GET" | "POST" | "PUT" | "PATCH",
    path: string,
    body?: unknown,
    /** How long the machine may take to answer, for a call whose work takes long; 30 s otherwise. */
    timeoutMs?: number,
  ): Promise<MachineAnswer>;
  /**
   * A POST whose body is bytes rather than JSON, with a deadline of its own. The hot update
   * is megabytes, and the machine unpacks, boots and commits it before answering — a timeout
   * sized for a settings write would call a working upgrade dead halfway through.
   */
  abstract postBytes(
    path: string,
    contentType: string,
    body: Buffer,
    timeoutMs: number,
    /** Request headers beyond the ones every call carries. */
    headers?: Record<string, string>,
  ): Promise<MachineAnswer>;
}

/**
 * One client per (machine, session): `agent` dials the machine's server through its session,
 * `port` is the server's port over there. `headers` ride on every call (the adoption time a
 * reading of that machine's Sessions carries, see runtime/session-sources.ts).
 */
export function machineApi(
  agent: http.Agent,
  port: number,
  cookie: string,
  headers: Record<string, string> = {},
): MachineApi {
  /** One request, answered whole — so both shapes agree on Host, cookie and what a failure is. */
  const send = (
    method: string,
    path: string,
    payload: Buffer | null,
    contentType: string,
    timeoutMs: number,
    extra: Record<string, string> = {},
  ): Promise<MachineAnswer> =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          agent,
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: {
            ...headers,
            ...extra,
            host: `localhost:${port}`,
            cookie,
            ...(payload === null
              ? {}
              : { "content-type": contentType, "content-length": String(payload.length) }),
          },
          timeout: timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            const retryAfter = retryAfterOf(res.headers["retry-after"]);
            resolve({
              status: res.statusCode ?? 0,
              text: Buffer.concat(chunks).toString("utf8"),
              ...(retryAfter === null ? {} : { retryAfter }),
            });
          });
          // `end` is the only settling event on the happy path. A machine that closes the
          // channel after the headers and before the body — its server restarting under a
          // hot update, the session dropping mid-answer — ends the response without `end`,
          // and the request itself need not error once headers were received. Left alone,
          // the promise would hang the job that made it.
          res.on("error", reject);
          res.on("close", () => {
            if (!res.complete) reject(new Error("the machine's server closed mid-answer"));
          });
        },
      );
      req.on("timeout", () => {
        req.destroy();
        reject(new Error("the machine's server did not answer in time"));
      });
      req.on("error", reject);
      if (payload === null) req.end();
      else req.end(payload);
    });

  return {
    request: (method, path, body, timeoutMs = 30_000) =>
      send(
        method,
        path,
        body === undefined ? null : Buffer.from(JSON.stringify(body)),
        "application/json",
        timeoutMs,
      ),
    postBytes: (path, contentType, body, timeoutMs, headers) =>
      send("POST", path, body, contentType, timeoutMs, headers),
  };
}

/**
 * The seconds a `retry-after` header asks for. Delay-seconds is the form a PenguinHarness server
 * sends; an HTTP-date, which none does, still asks for a retry, so it reads as one second rather
 * than as no header at all.
 */
function retryAfterOf(value: string | undefined): number | null {
  if (value === undefined) return null;
  const said = value.trim();
  if (said === "") return null;
  return /^\d+$/.test(said) ? Number(said) : 1;
}
