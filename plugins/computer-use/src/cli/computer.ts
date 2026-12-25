/**
 * Client-side `penguin computer …` command calling
 * `POST /api/projects/:projectId/computer-use/run`.
 *
 * Reads `--text-file` locally in the CLI process (so secrets never pass as server paths), sends
 * the command line to the server's HTTP route, prints stdout/stderr, and saves any returned
 * screenshot files under `--out-dir` (or the current directory, never overwriting).
 */
import fs from "node:fs";
import path from "node:path";
import type { CliCommandCode, CliCommandContext } from "@prismshadow/penguin-core/cli";
import {
  ApiError,
  ServerClient,
  resolveConnection,
  type CliHostMessages,
} from "@prismshadow/penguin-library-cli";
import type { ComputerUseRunResponse } from "../routes.js";

interface CommandNode {
  helpOption(flags: false): CommandNode;
  allowUnknownOption(allow?: boolean): CommandNode;
  allowExcessArguments(allow?: boolean): CommandNode;
  argument(name: string, description?: string): CommandNode;
  action(fn: (args: string[]) => void | Promise<void>): CommandNode;
}

export interface ComputerHttpClient {
  run(
    projectId: string,
    body: {
      args: string[];
      language: "en" | "zh";
      sessionId?: string;
      files?: Array<{ value: string; name: string; data: string }>;
    },
  ): Promise<ComputerUseRunResponse>;
}

export interface ComputerCliRuntime {
  env?: Readonly<Record<string, string | undefined>>;
  readFile?: (filePath: string) => { name: string; data: Uint8Array };
  saveFile?: (dir: string, file: { name: string; mimeType?: string; data: Uint8Array }) => string;
  connect?: (messages: CliHostMessages) => Promise<ComputerHttpClient>;
}

export class ComputerCliError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The values an option takes on a command line (`--x v`, `--x=v`), up to a bare `--`. */
export function optionValues(args: readonly string[], option: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") break;
    if (arg === option && i + 1 < args.length) values.push(args[++i]!);
    else if (arg.startsWith(`${option}=`)) values.push(arg.slice(option.length + 1));
  }
  return values;
}

function defaultReadFile(filePath: string): { name: string; data: Uint8Array } {
  const abs = path.resolve(filePath);
  return { name: path.basename(abs), data: fs.readFileSync(abs) };
}

function writeNew(dir: string, wanted: string, data: Uint8Array): string {
  const ext = path.extname(wanted);
  const stem = wanted.slice(0, wanted.length - ext.length);
  for (let n = 0; ; n++) {
    const target = path.join(dir, n === 0 ? wanted : `${stem}-${n}${ext}`);
    try {
      fs.writeFileSync(target, data, { flag: "wx" });
      return target;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

function defaultSaveFile(
  dir: string,
  file: { name: string; mimeType?: string; data: Uint8Array },
): string {
  if (path.basename(file.name) !== file.name || file.name === "." || file.name === "..") {
    throw new ComputerCliError("invalid_file", `'${file.name}' is not a plain file name`);
  }
  const resolved = path.resolve(dir);
  fs.mkdirSync(resolved, { recursive: true });
  return writeNew(resolved, file.name, file.data);
}

function defaultConnect(messages: CliHostMessages): Promise<ComputerHttpClient> {
  return resolveConnection({ autoStart: true }, messages).then((conn) => {
    const client = new ServerClient(conn, messages);
    return {
      run: (projectId, body) =>
        client.request<ComputerUseRunResponse>(
          "POST",
          `/api/projects/${encodeURIComponent(projectId)}/computer-use/run`,
          body,
        ),
    };
  });
}

function formatError(err: unknown): string {
  if (err instanceof ComputerCliError) return `error: ${err.code}: ${err.message}\n`;
  if (err instanceof ApiError) {
    const msg = err.detail !== "" ? err.detail : err.message;
    return `error: ${err.code}: ${msg}\n`;
  }
  return `error: request_failed: ${err instanceof Error ? err.message : String(err)}\n`;
}

export function computerCliCommand(
  runtime: ComputerCliRuntime = {},
): CliCommandCode<CliHostMessages> {
  const readFile = runtime.readFile ?? defaultReadFile;
  const saveFile = runtime.saveFile ?? defaultSaveFile;
  const connect = runtime.connect ?? defaultConnect;
  return {
    register(command, ctx: CliCommandContext<CliHostMessages>) {
      (command as unknown as CommandNode)
        .helpOption(false)
        .allowUnknownOption()
        .allowExcessArguments()
        .argument("[args...]")
        .action(async (args) => {
          const argv = args ?? [];
          try {
            const env = runtime.env ?? process.env;
            const projectId = env.PENGUIN_PROJECT_ID?.trim() || "default_project";
            const sessionId = env.PENGUIN_SESSION_ID?.trim() || "";
            const files: Array<{ value: string; name: string; data: string }> = [];
            for (const value of optionValues(argv, "--text-file")) {
              if (files.some((f) => f.value === value)) continue;
              const loaded = readFile(value);
              files.push({
                value,
                name: loaded.name,
                data: Buffer.from(loaded.data).toString("base64"),
              });
            }
            const http = await connect(ctx.messages);
            const result = await http.run(projectId, {
              args: argv,
              language: ctx.messages.language === "zh" ? "zh" : "en",
              ...(sessionId !== "" ? { sessionId } : {}),
              ...(files.length > 0 ? { files } : {}),
            });
            if (result.stdout !== "") ctx.stdout.write(result.stdout);
            if (result.stderr !== "") ctx.stderr.write(result.stderr);
            let saveFailed = false;
            if (result.files !== undefined && result.files.length > 0) {
              const outDir = optionValues(argv, "--out-dir").at(-1) ?? ".";
              for (const file of result.files) {
                try {
                  saveFile(outDir, {
                    name: file.name,
                    ...(file.mimeType !== undefined ? { mimeType: file.mimeType } : {}),
                    data: Buffer.from(file.data, "base64"),
                  });
                } catch (err) {
                  ctx.stderr.write(formatError(err));
                  saveFailed = true;
                }
              }
            }
            ctx.exit(saveFailed && result.exitCode === 0 ? 1 : result.exitCode);
          } catch (err) {
            ctx.stderr.write(formatError(err));
            ctx.exit(1);
          }
        });
    },
  };
}
