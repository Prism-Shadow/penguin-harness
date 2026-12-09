import { addAbortSignal, type Readable } from "node:stream";
import { open } from "node:fs/promises";
import { constants } from "node:fs";
import { request } from "node:http";
import path from "node:path";
import type { Command } from "commander";
import { protectedPathHit } from "@prismshadow/penguin-core";
import {
  CODEMODE_DATA_ROOT_ENV,
  CODEMODE_LEASE_ENV,
  MAX_JSON_ARGUMENT_BYTES,
  MAX_RESULT_BYTES,
  MCP_LEASE_ENV,
  type JsonValue,
  type McpCliRequest,
  type McpCliResponse,
} from "@prismshadow/penguin-core/codemode";
import type { CliCommandCode } from "@prismshadow/penguin-core/cli";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { Messages } from "@prismshadow/penguin-server/cli";

async function readUtf8(stream: Readable, limit: number, signal: AbortSignal): Promise<string> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const part of addAbortSignal(signal, stream)) {
    const bytes = Buffer.isBuffer(part) ? part : Buffer.from(part);
    length += bytes.length;
    if (length > limit) throw new Error(`The input exceeds ${limit} bytes.`);
    chunks.push(bytes);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
}

async function readLocalFile(file: string, limit: number, signal: AbortSignal): Promise<string> {
  const target = path.resolve(file);
  const dataRoot = process.env[CODEMODE_DATA_ROOT_ENV];
  if (await protectedPathHit(target, dataRoot === undefined ? undefined : { dataRoot })) {
    throw new Error("Cannot read a protected credential file.");
  }
  const handle = await open(target, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) {
      throw new Error(`Expected a regular UTF-8 file of up to ${limit} bytes.`);
    }
    return await readUtf8(handle.createReadStream({ autoClose: false }), limit, signal);
  } finally {
    await handle.close();
  }
}

async function submitMcp(
  port: number,
  token: string,
  input: McpCliRequest,
  signal: AbortSignal,
): Promise<McpCliResponse> {
  const body = JSON.stringify(input);
  return await new Promise<McpCliResponse>((resolve, reject) => {
    const call = request(
      {
        hostname: "127.0.0.1",
        port,
        method: "POST",
        path: "/mcp",
        signal,
        agent: false,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
      },
      (response) => {
        void readUtf8(response, MAX_RESULT_BYTES, signal)
          .then((text) => resolve(JSON.parse(text) as McpCliResponse))
          .catch(reject);
      },
    );
    call.once("error", reject);
    call.end(body);
  });
}

function parsePlainJsonObject(raw: string): Record<string, JsonValue> {
  if (Buffer.byteLength(raw, "utf8") > MAX_JSON_ARGUMENT_BYTES) {
    throw new Error(`Tool arguments exceed maximum size of ${MAX_JSON_ARGUMENT_BYTES} bytes.`);
  }
  const parsed: unknown = JSON.parse(raw);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Tool arguments must be a JSON object.");
  }
  return parsed as Record<string, JsonValue>;
}

@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.mcp",
        key: "mcp",
        summary: {
          en: "Discover and execute MCP tools and resources in the active Agent Session",
          zh: "在当前 Agent Session 中发现与调用 MCP 工具和资源",
        },
      },
    ],
  },
})
export class McpCommand {
  @Bind("cli.mcp") command!: CliCommandCode<Messages>;

  setup() {
    this.command = {
      register: (node, ctx) => {
        const command = node as Command;
        const zh = ctx.messages.language === "zh";
        const say = (en: string, chinese: string) => (zh ? chinese : en);

        const fail = (status: number, message: string) => {
          ctx.stderr.write(message + "\n");
          ctx.exit(status);
        };

        const resolveLease = (): { port: number; token: string } | null => {
          const lease =
            process.env[MCP_LEASE_ENV] ??
            (process.env[CODEMODE_LEASE_ENV] !== "off"
              ? process.env[CODEMODE_LEASE_ENV]
              : undefined);
          const match = /^(\d{1,5}):([A-Za-z0-9_-]{43})$/.exec(lease ?? "");
          if (!match) {
            fail(
              1,
              say(
                "Run this command inside an active foreground Agent tool call.",
                "请在 Agent 当前运行的前台工具调用中执行此命令。",
              ),
            );
            return null;
          }
          return { port: Number(match[1]), token: match[2]! };
        };

        const runWithLease = async (
          req: McpCliRequest,
          onSuccess: (res: Extract<McpCliResponse, { ok: true }>) => void,
          opts?: { json?: boolean; writeErrorData?: boolean },
        ) => {
          const lease = resolveLease();
          if (!lease) return;
          const controller = new AbortController();
          const interrupt = () => controller.abort();
          process.on("SIGINT", interrupt);
          const { signal } = controller;
          try {
            const res = await submitMcp(lease.port, lease.token, req, signal);
            if ("warnings" in res && Array.isArray(res.warnings)) {
              for (const w of res.warnings) ctx.stderr.write(`${w}\n`);
            }
            if (!res.ok) {
              ctx.stderr.write(`${res.error.message}\n`);
              if (opts?.writeErrorData && res.data !== undefined) {
                if (opts.json) {
                  ctx.stdout.write(JSON.stringify(res.data, null, 2) + "\n");
                } else if (res.text !== undefined && res.text !== "") {
                  ctx.stdout.write(res.text + (res.text.endsWith("\n") ? "" : "\n"));
                }
              } else if (opts?.json && opts?.writeErrorData) {
                ctx.stdout.write(JSON.stringify({ ok: false, error: res.error }, null, 2) + "\n");
              }
              ctx.exit(res.error.code === "invalid_arguments" ? 2 : 1);
              return;
            }
            onSuccess(res);
          } catch {
            fail(
              1,
              signal.aborted
                ? say("MCP request was cancelled.", "MCP 请求已取消。")
                : say(
                    "The active Session's MCP bridge is unavailable.",
                    "无法连接当前 Session 的 MCP 桥接服务。",
                  ),
            );
          } finally {
            process.off("SIGINT", interrupt);
          }
        };

        command
          .command("servers")
          .description(
            say("List configured MCP servers and their status", "列出已配置的 MCP 服务器及其状态"),
          )
          .option(
            "--connect",
            say("Connect pending on-demand servers before listing", "列出前连接待命的按需服务器"),
          )
          .option("--json", ctx.messages.common.json)
          .action(async (opts: { connect?: boolean; json?: boolean }) => {
            await runWithLease(
              { action: "servers", ...(opts.connect ? { connect: true } : {}) },
              (res) => {
                if (opts.json) {
                  ctx.stdout.write(JSON.stringify(res.data, null, 2) + "\n");
                  return;
                }
                const list = Array.isArray(res.data) ? res.data : [];
                if (list.length === 0) {
                  ctx.stdout.write(say("(no MCP servers configured)\n", "（未配置 MCP 服务器）\n"));
                  return;
                }
                for (const item of list as Array<Record<string, unknown>>) {
                  const desc =
                    typeof item["description"] === "string" && item["description"]
                      ? `: ${item["description"]}`
                      : "";
                  const tools =
                    typeof item["tools"] === "number" ? ` (${item["tools"]} tools)` : "";
                  const err =
                    typeof item["error_message"] === "string" && item["error_message"]
                      ? ` (${item["error_message"]})`
                      : "";
                  ctx.stdout.write(
                    `${String(item["server"])} [${String(item["exposure"])}, ${String(item["transport"])}] — ${String(item["status"])}${tools}${desc}${err}\n`,
                  );
                }
              },
              { json: opts.json },
            );
          });

        command
          .command("search")
          .description(
            say("Search MCP tools across configured servers", "在已配置的 MCP 服务器中搜索工具"),
          )
          .argument("[query]", say("Search query", "搜索关键词"))
          .option("--server <name>", say("Restrict search to one MCP server", "仅搜索指定服务器"))
          .option(
            "--limit <n>",
            say("Maximum matches (1-100, default 20)", "最大返回数量（1-100，默认 20）"),
          )
          .option("--json", ctx.messages.common.json)
          .action(
            async (
              query: string | undefined,
              opts: { server?: string; limit?: string; json?: boolean },
            ) => {
              let limit = 20;
              if (opts.limit !== undefined) {
                const parsed = Number(opts.limit);
                if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
                  fail(
                    2,
                    say(
                      "Expected --limit to be an integer between 1 and 100.",
                      "--limit 必须是 1 到 100 之间的整数。",
                    ),
                  );
                  return;
                }
                limit = parsed;
              }
              await runWithLease(
                {
                  action: "search",
                  ...(query !== undefined ? { query } : {}),
                  ...(opts.server !== undefined ? { server: opts.server } : {}),
                  limit,
                },
                (res) => {
                  if (opts.json) {
                    ctx.stdout.write(JSON.stringify(res.data, null, 2) + "\n");
                    return;
                  }
                  const matches = Array.isArray(res.data) ? res.data : [];
                  if (matches.length === 0) {
                    ctx.stdout.write(
                      say("(no matching MCP tools)\n", "（未找到匹配的 MCP 工具）\n"),
                    );
                    return;
                  }
                  for (const m of matches as Array<Record<string, unknown>>) {
                    ctx.stdout.write(
                      `${String(m["server"])} ${String(m["tool"])} [${String(m["permission"])}] — ${String(m["description"] ?? "")}\n`,
                    );
                  }
                },
                { json: opts.json },
              );
            },
          );

        command
          .command("schema")
          .description(
            say(
              "Inspect the JSON schema and permission of one MCP tool",
              "查看指定 MCP 工具的 JSON Schema 与权限级别",
            ),
          )
          .argument("<server>", say("MCP server name", "MCP 服务器名称"))
          .argument("<tool>", say("MCP tool name", "MCP 工具名称"))
          .option("--json", ctx.messages.common.json)
          .action(async (server: string, tool: string, opts: { json?: boolean }) => {
            await runWithLease(
              { action: "schema", server, tool },
              (res) => {
                ctx.stdout.write(JSON.stringify(res.data, null, 2) + "\n");
              },
              { json: opts.json },
            );
          });

        command
          .command("call")
          .description(say("Invoke an MCP tool", "调用指定的 MCP 工具"))
          .argument("<server>", say("MCP server name", "MCP 服务器名称"))
          .argument("<tool>", say("MCP tool name", "MCP 工具名称"))
          .argument("[json]", say("JSON object arguments", "JSON 对象参数"))
          .option(
            "--stdin",
            say("Read JSON arguments from standard input", "从标准输入读取 JSON 参数"),
          )
          .option("--args-json <object>", say("Pass JSON object arguments", "传入 JSON 对象参数"))
          .option(
            "--args-file <path>",
            say("Read JSON arguments from a UTF-8 file", "从 UTF-8 文件读取 JSON 参数"),
          )
          .option("--json", ctx.messages.common.json)
          .action(
            async (
              server: string,
              tool: string,
              positionalJson: string | undefined,
              opts: {
                stdin?: boolean;
                argsJson?: string;
                argsFile?: string;
                json?: boolean;
              },
            ) => {
              const sources = [
                positionalJson !== undefined,
                opts.stdin === true,
                opts.argsJson !== undefined,
                opts.argsFile !== undefined,
              ].filter(Boolean).length;
              if (sources > 1) {
                fail(
                  2,
                  say(
                    "Choose at most one argument source: [json], --stdin, --args-json, or --args-file.",
                    "请最多选择一种参数来源：[json]、--stdin、--args-json 或 --args-file。",
                  ),
                );
                return;
              }
              const controller = new AbortController();
              const interrupt = () => controller.abort();
              process.on("SIGINT", interrupt);
              let args: Record<string, JsonValue> = {};
              try {
                if (positionalJson !== undefined) {
                  args = parsePlainJsonObject(positionalJson);
                } else if (opts.argsJson !== undefined) {
                  args = parsePlainJsonObject(opts.argsJson);
                } else if (opts.stdin) {
                  const raw = await readUtf8(
                    process.stdin,
                    MAX_JSON_ARGUMENT_BYTES,
                    controller.signal,
                  );
                  args = parsePlainJsonObject(raw);
                } else if (opts.argsFile !== undefined) {
                  const raw = await readLocalFile(
                    opts.argsFile,
                    MAX_JSON_ARGUMENT_BYTES,
                    controller.signal,
                  );
                  args = parsePlainJsonObject(raw);
                }
              } catch (err) {
                process.off("SIGINT", interrupt);
                fail(2, err instanceof Error ? err.message : String(err));
                return;
              }
              process.off("SIGINT", interrupt);

              await runWithLease(
                { action: "call", server, tool, args },
                (res) => {
                  if (opts.json) {
                    ctx.stdout.write(JSON.stringify(res.data, null, 2) + "\n");
                    return;
                  }
                  const text =
                    res.text !== undefined ? res.text : JSON.stringify(res.data, null, 2);
                  if (text !== "") {
                    ctx.stdout.write(text + (text.endsWith("\n") ? "" : "\n"));
                  }
                },
                { json: opts.json, writeErrorData: true },
              );
            },
          );

        command
          .command("resources")
          .description(say("List MCP resources and resource templates", "列出 MCP 资源与资源模板"))
          .option("--server <name>", say("Restrict to one MCP server", "仅列出指定服务器"))
          .option("--json", ctx.messages.common.json)
          .action(async (opts: { server?: string; json?: boolean }) => {
            await runWithLease(
              {
                action: "resources",
                ...(opts.server !== undefined ? { server: opts.server } : {}),
              },
              (res) => {
                if (opts.json) {
                  ctx.stdout.write(JSON.stringify(res.data, null, 2) + "\n");
                  return;
                }
                const list = Array.isArray(res.data) ? res.data : [];
                if (list.length === 0) {
                  ctx.stdout.write(say("(no MCP resources)\n", "（无 MCP 资源）\n"));
                  return;
                }
                for (const item of list as Array<Record<string, unknown>>) {
                  const target = String(item["uri"] ?? item["uriTemplate"] ?? "");
                  const desc =
                    typeof item["description"] === "string" && item["description"]
                      ? `: ${item["description"]}`
                      : "";
                  ctx.stdout.write(
                    `${String(item["server"])} ${target} — ${String(item["name"] ?? "")}${desc}\n`,
                  );
                }
              },
              { json: opts.json },
            );
          });

        command
          .command("read-resource")
          .description(say("Read an MCP resource by URI", "按 URI 读取 MCP 资源"))
          .argument("<server>", say("MCP server name", "MCP 服务器名称"))
          .argument("<uri>", say("Resource URI", "资源 URI"))
          .option("--json", ctx.messages.common.json)
          .action(async (server: string, uri: string, opts: { json?: boolean }) => {
            await runWithLease(
              { action: "read-resource", server, uri },
              (res) => {
                if (opts.json) {
                  ctx.stdout.write(JSON.stringify(res.data, null, 2) + "\n");
                  return;
                }
                if (res.text !== undefined && res.text !== "") {
                  ctx.stdout.write(res.text + (res.text.endsWith("\n") ? "" : "\n"));
                }
              },
              { json: opts.json, writeErrorData: true },
            );
          });
      },
    };
  }
}
