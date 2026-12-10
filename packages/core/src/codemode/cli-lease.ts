import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { CodemodeRequest, CodemodeResult, McpCliRequest, McpCliResponse } from "./protocol.js";
import { MAX_CLI_REQUEST_BYTES } from "./protocol.js";
import { validateCodemodeRequest } from "./executor.js";
import { rejectCodemode } from "../environment/tools/codemode.js";

/** Foreground lease server for `penguin codemode` (one-use) and `penguin mcp` (within the active foreground command window). */
export async function openCodemodeCliLease(
  execute?: (request: CodemodeRequest, signal: AbortSignal) => Promise<CodemodeResult>,
  mcp?: (request: McpCliRequest, signal: AbortSignal) => Promise<McpCliResponse>,
) {
  const token = randomBytes(32).toString("base64url");
  const credential = Buffer.from(`Bearer ${token}`);
  const lifetime = new AbortController();
  let inFlightCount = 0;
  let used = false;
  const activeSockets = new Set<import("node:net").Socket>();
  const activeExecutions = new Set<Promise<void>>();
  function respondJson(res: ServerResponse, status: number, body: unknown) {
    if (res.destroyed) return;
    res.writeHead(status, { "content-type": "application/json", connection: "close" });
    res.end(JSON.stringify(body));
  }
  const server = createServer(
    { headersTimeout: 5_000, requestTimeout: 10_000 },
    async (req, res) => {
      const supplied = Buffer.from(req.headers.authorization ?? "");
      const validAuth =
        !lifetime.signal.aborted &&
        supplied.length === credential.length &&
        timingSafeEqual(supplied, credential);

      if (req.method === "POST" && req.url === "/mcp") {
        if (!validAuth || !mcp) {
          respondJson(res, 403, {
            ok: false,
            error: {
              code: "mcp_lease_invalid",
              message: "The foreground command lease is invalid or expired.",
            },
          } satisfies McpCliResponse);
          return;
        }
        inFlightCount += 1;
        activeSockets.add(req.socket);
        const connection = new AbortController();
        res.once("close", () => connection.abort());
        const signal = AbortSignal.any([lifetime.signal, connection.signal]);
        const current = (async () => {
          const chunks: Buffer[] = [];
          let bytes = 0;
          try {
            for await (const chunk of req.iterator({ destroyOnReturn: false })) {
              bytes += chunk.length;
              if (bytes > MAX_CLI_REQUEST_BYTES) {
                respondJson(res, 400, {
                  ok: false,
                  error: {
                    code: "invalid_arguments",
                    message: "The MCP request payload is too large.",
                  },
                } satisfies McpCliResponse);
                return;
              }
              chunks.push(chunk);
            }
            let payload: unknown;
            try {
              payload = JSON.parse(
                new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
              );
            } catch {
              respondJson(res, 400, {
                ok: false,
                error: {
                  code: "invalid_arguments",
                  message: "Expected a UTF-8 JSON MCP request.",
                },
              } satisfies McpCliResponse);
              return;
            }
            if (
              payload === null ||
              typeof payload !== "object" ||
              Array.isArray(payload) ||
              typeof (payload as { action?: unknown }).action !== "string"
            ) {
              respondJson(res, 400, {
                ok: false,
                error: {
                  code: "invalid_arguments",
                  message: "Invalid MCP bridge request.",
                },
              } satisfies McpCliResponse);
              return;
            }
            if (!signal.aborted) {
              req.socket.setTimeout(0);
              respondJson(res, 200, await mcp(payload as McpCliRequest, signal));
            }
          } catch {
            respondJson(res, 500, {
              ok: false,
              error: {
                code: "mcp_bridge_fault",
                message: "The Session MCP bridge could not complete the request.",
              },
            } satisfies McpCliResponse);
          } finally {
            inFlightCount = Math.max(0, inFlightCount - 1);
            activeSockets.delete(req.socket);
          }
        })();
        activeExecutions.add(current);
        try {
          await current;
        } finally {
          activeExecutions.delete(current);
        }
        return;
      }

      if (req.method !== "POST" || req.url !== "/codemode" || !execute || used || !validAuth) {
        respondJson(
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
      inFlightCount += 1;
      activeSockets.add(req.socket);
      const connection = new AbortController();
      res.once("close", () => connection.abort());
      const signal = AbortSignal.any([lifetime.signal, connection.signal]);
      const current = (async () => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        try {
          for await (const chunk of req.iterator({ destroyOnReturn: false })) {
            bytes += chunk.length;
            if (bytes > MAX_CLI_REQUEST_BYTES) {
              respondJson(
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
            respondJson(
              res,
              400,
              rejectCodemode("invalid_arguments", "Expected a UTF-8 JSON script request."),
            );
            return;
          }
          const checked = validateCodemodeRequest(payload);
          if ("error" in checked) {
            respondJson(res, 400, rejectCodemode(checked.error.code, checked.error.message));
            return;
          }
          if (!signal.aborted) {
            req.socket.setTimeout(0);
            respondJson(res, 200, await execute(checked.request, signal));
          }
        } catch {
          respondJson(
            res,
            500,
            rejectCodemode("sandbox_fault", "CodeMode could not complete the request."),
          );
        } finally {
          inFlightCount = Math.max(0, inFlightCount - 1);
          activeSockets.delete(req.socket);
        }
      })();
      activeExecutions.add(current);
      try {
        await current;
      } finally {
        activeExecutions.delete(current);
      }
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
      return inFlightCount > 0;
    },
    async close() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      for (const sock of activeSockets) sock.destroy();
      server.close();
      server.closeAllConnections();
      await Promise.allSettled([...activeExecutions]);
    },
  };
}
