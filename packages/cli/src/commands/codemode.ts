import { addAbortSignal, type Readable } from "node:stream";
import { open } from "node:fs/promises";
import { constants } from "node:fs";
import { request } from "node:http";
import path from "node:path";
import type { Command } from "commander";
import { protectedPathHit } from "@prismshadow/penguin-core";
import {
  CODEMODE_DISABLED_MESSAGE,
  CODEMODE_DATA_ROOT_ENV,
  CODEMODE_LEASE_ENV,
  MAX_CODE_BYTES,
  MAX_INPUT_BYTES,
  MAX_RESULT_BYTES,
  validateCodemodeRequest,
  type CodemodeRequest,
  type CodemodeResult,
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

async function submit(port: number, token: string, input: CodemodeRequest, signal: AbortSignal) {
  const body = JSON.stringify(input);
  return await new Promise<CodemodeResult>((resolve, reject) => {
    const call = request(
      {
        hostname: "127.0.0.1",
        port,
        method: "POST",
        path: "/codemode",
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
          .then((text) => resolve(JSON.parse(text) as CodemodeResult))
          .catch(reject);
      },
    );
    call.once("error", reject);
    call.end(body);
  });
}

interface Options {
  file?: string;
  inputJson?: string;
  inputFile?: string;
  json?: boolean;
}

@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.codemode",
        key: "codemode",
        summary: {
          en: "Run a script in the active Agent Session",
          zh: "在当前 Agent Session 中运行脚本",
        },
      },
    ],
  },
})
export class CodemodeCommand {
  @Bind("cli.codemode") command!: CliCommandCode<Messages>;

  setup() {
    this.command = {
      register: (node, ctx) => {
        const command = node as Command;
        const zh = ctx.messages.language === "zh";
        const say = (en: string, chinese: string) => (zh ? chinese : en);
        command
          .argument("[-]", say("Read the script from standard input", "从标准输入读取脚本"))
          .option(
            "--file <path>",
            say("Read the script from a UTF-8 file", "从 UTF-8 文件读取脚本"),
          )
          .option(
            "--input-json <object>",
            say("Pass a JSON object to the script", "向脚本传入 JSON 对象"),
          )
          .option(
            "--input-file <path>",
            say("Read the JSON input from a UTF-8 file", "从 UTF-8 文件读取 JSON 参数"),
          )
          .option("--json", ctx.messages.common.json)
          .action(async (source: string | undefined, opts: Options) => {
            const fail = (status: number, message: string) => {
              ctx.stderr.write(message + "\n");
              ctx.exit(status);
            };
            if (
              (source !== undefined && source !== "-") ||
              (source === "-") === (opts.file !== undefined)
            ) {
              fail(
                2,
                say(
                  "Choose exactly one script source: --file <path> or -.",
                  "请选择一种脚本来源：--file <path> 或 -。",
                ),
              );
              return;
            }
            if (opts.inputJson !== undefined && opts.inputFile !== undefined) {
              fail(
                2,
                say(
                  "Choose --input-json or --input-file.",
                  "请选择 --input-json 或 --input-file。",
                ),
              );
              return;
            }
            const controller = new AbortController();
            const interrupt = () => controller.abort();
            process.on("SIGINT", interrupt);
            const { signal } = controller;
            try {
              let input: CodemodeRequest;
              try {
                const code =
                  opts.file === undefined
                    ? await readUtf8(process.stdin, MAX_CODE_BYTES, signal)
                    : await readLocalFile(opts.file, MAX_CODE_BYTES, signal);
                const args =
                  opts.inputFile === undefined
                    ? opts.inputJson
                    : await readLocalFile(opts.inputFile, MAX_INPUT_BYTES, signal);
                const checked = validateCodemodeRequest({
                  code,
                  ...(args === undefined ? {} : { input: JSON.parse(args) }),
                });
                if ("error" in checked) throw new Error(checked.error.message);
                input = checked.request;
              } catch (error) {
                fail(
                  signal.aborted ? 1 : 2,
                  signal.aborted
                    ? say("CodeMode was cancelled.", "CodeMode 已取消。")
                    : error instanceof Error
                      ? error.message
                      : String(error),
                );
                return;
              }
              const lease = process.env[CODEMODE_LEASE_ENV];
              if (lease === "off") {
                fail(1, `codemode_disabled: ${CODEMODE_DISABLED_MESSAGE}`);
                return;
              }
              const match = /^(\d{1,5}):([A-Za-z0-9_-]{43})$/.exec(lease ?? "");
              if (!match) {
                fail(
                  1,
                  say(
                    "Run this command inside an active foreground Agent tool call.",
                    "请在 Agent 当前运行的前台工具调用中执行此命令。",
                  ),
                );
                return;
              }
              const result = await submit(Number(match[1]), match[2]!, input, signal);
              if (result.error) {
                ctx.stderr.write(`${result.error.code}: ${result.error.message}\n`);
              }
              if (result.execution_id !== undefined) {
                ctx.stdout.write(
                  JSON.stringify(
                    opts.json ? result : result.output,
                    null,
                    opts.json ? undefined : 2,
                  ) + "\n",
                );
              }
              if (result.status !== "completed")
                ctx.exit(result.error?.code === "invalid_arguments" ? 2 : 1);
            } catch {
              fail(
                1,
                signal.aborted
                  ? say("CodeMode was cancelled.", "CodeMode 已取消。")
                  : say(
                      "The active Session's CodeMode connection is unavailable.",
                      "无法连接当前 Session 的 CodeMode。",
                    ),
              );
            } finally {
              process.off("SIGINT", interrupt);
            }
          });
      },
    };
  }
}
