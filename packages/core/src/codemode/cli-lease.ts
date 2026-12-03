import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { CodemodeRequest, CodemodeResult } from "./protocol.js";
import { MAX_CLI_REQUEST_BYTES } from "./protocol.js";
import { validateCodemodeRequest } from "./executor.js";
import { rejectCodemode } from "../environment/tools/codemode.js";

/** One submission to the approved, foreground tool call that started this listener. */
export async function openCodemodeCliLease(
  execute: (request: CodemodeRequest, signal: AbortSignal) => Promise<CodemodeResult>,
) {
  const token = randomBytes(32).toString("base64url");
  const credential = Buffer.from(`Bearer ${token}`);
  const lifetime = new AbortController();
  let busy = false;
  let used = false;
  let active: import("node:net").Socket | undefined;
  let execution: Promise<void> | undefined;
  function respond(res: ServerResponse, status: number, result: CodemodeResult) {
    if (res.destroyed) return;
    res.writeHead(status, { "content-type": "application/json", connection: "close" });
    res.end(JSON.stringify(result));
  }
  const server = createServer(
    { headersTimeout: 5_000, requestTimeout: 10_000 },
    async (req, res) => {
      const supplied = Buffer.from(req.headers.authorization ?? "");
      if (
        req.method !== "POST" ||
        req.url !== "/codemode" ||
        used ||
        lifetime.signal.aborted ||
        supplied.length !== credential.length ||
        !timingSafeEqual(supplied, credential)
      ) {
        respond(
          res,
          403,
          rejectCodemode(
            "codemode_lease_invalid",
            "The foreground command lease is invalid or expired.",
          ),
        );
        return;
      }
      used = true;
      busy = true;
      active = req.socket;
      const connection = new AbortController();
      res.once("close", () => connection.abort());
      const signal = AbortSignal.any([lifetime.signal, connection.signal]);
      execution = (async () => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        try {
          for await (const chunk of req.iterator({ destroyOnReturn: false })) {
            bytes += chunk.length;
            if (bytes > MAX_CLI_REQUEST_BYTES) {
              respond(
                res,
                400,
                rejectCodemode("invalid_arguments", "The script request is too large."),
              );
              return;
            }
            chunks.push(chunk);
          }
          let payload: Parameters<typeof validateCodemodeRequest>[0];
          try {
            payload = JSON.parse(
              new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
            );
          } catch {
            respond(
              res,
              400,
              rejectCodemode("invalid_arguments", "Expected a UTF-8 JSON script request."),
            );
            return;
          }
          const checked = validateCodemodeRequest(payload);
          if ("error" in checked) {
            respond(res, 400, rejectCodemode(checked.error.code, checked.error.message));
            return;
          }
          if (!signal.aborted) {
            req.socket.setTimeout(0);
            respond(res, 200, await execute(checked.request, signal));
          }
        } catch {
          respond(
            res,
            500,
            rejectCodemode("sandbox_fault", "CodeMode could not complete the request."),
          );
        } finally {
          busy = false;
          active = undefined;
        }
      })();
      await execution;
    },
  );
  server.setTimeout(10_000, (socket) => {
    socket.destroy();
  });
  server.maxConnections = 16;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  const { port } = server.address() as AddressInfo;
  return {
    value: `${port}:${token}`,
    get busy() {
      return busy;
    },
    async close() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      active?.destroy();
      server.close();
      server.closeAllConnections();
      await execution;
    },
  };
}
