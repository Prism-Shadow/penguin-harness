/**
 * `penguin tools …`: client-side CLI commands calling the plugin's HTTP API at
 * `/api/projects/:projectId/multimodal-tools`.
 *
 * Local files (`--image`, `--audio`, `--ref`) are read directly in the CLI process and sent as
 * `{ data: <base64>, mimeType }` in the JSON body; generated files are saved directly under
 * `--out` (or the current directory, never overwriting an existing file).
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
import { typeByName } from "../media.js";
import type { Operation } from "../operations.js";
import type { RunRecord } from "../runs.js";
import { stringsFor, type Strings } from "../strings.js";
import type { OperationView } from "../tools.js";

/** How long a run in a Session keeps its caller waiting before it goes on by itself. */
export const ATTACHED_WAIT_MS = 240_000;

/** The part of commander's Command a code half uses (the host's commander builds the node). */
interface CommandNode {
  argument(name: string, description?: string): CommandNode;
  option(
    flags: string,
    description?: string,
    parse?: (value: string, previous: string[]) => string[],
    defaultValue?: string[],
  ): CommandNode;
  requiredOption(flags: string, description?: string): CommandNode;
  action(fn: (...args: unknown[]) => void | Promise<void>): CommandNode;
}

type Options = Record<string, string | string[] | boolean | undefined>;
type OptionValue = Options[string];

/** Inline file payload returned by `POST /:operation/run` when `includeFiles: true`. */
export interface InlineOutputFile {
  name: string;
  mimeType: string;
  data: string;
}

export type RunRouteResponse = RunRecord & {
  inlineFiles?: InlineOutputFile[];
};

/** Transport abstraction over the plugin's HTTP routes (real ServerClient or in-memory Hono in tests). */
export interface ToolsHttpClient {
  requestJson<T>(method: string, routePath: string, body?: unknown): Promise<T>;
  fetchBytes(routePath: string): Promise<Uint8Array>;
}

/** Injectable I/O hooks for local files and env (real fs/process.env by default; in-memory in tests). */
export interface ToolsCliRuntime {
  env?: Readonly<Record<string, string | undefined>>;
  readFile?: (filePath: string) => { name: string; data: Uint8Array };
  saveFile?: (dir: string, file: { name: string; mimeType: string; data: Uint8Array }) => string;
  connect?: (messages: CliHostMessages) => Promise<ToolsHttpClient>;
}

export class ToolsCliError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Collects a repeatable option's values in the order given. */
const collect = (value: string, previous: string[]) => [...previous, value];

function defaultConnect(messages: CliHostMessages): Promise<ToolsHttpClient> {
  return resolveConnection({ autoStart: true }, messages).then((conn) => {
    const client = new ServerClient(conn, messages);
    return {
      requestJson: <T>(method: string, routePath: string, body?: unknown) =>
        client.request<T>(method, routePath, body),
      async fetchBytes(routePath: string) {
        const res = await client.raw("GET", routePath);
        return new Uint8Array(await res.arrayBuffer());
      },
    };
  });
}

function defaultReadFile(filePath: string): { name: string; data: Uint8Array } {
  const abs = path.resolve(filePath);
  return { name: path.basename(abs), data: fs.readFileSync(abs) };
}

/** A path beside `wanted` that does not exist yet: `name.ext`, then `name-1.ext`, `name-2.ext` … */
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
  file: { name: string; mimeType: string; data: Uint8Array },
): string {
  if (path.basename(file.name) !== file.name || file.name === "." || file.name === "..") {
    throw new ToolsCliError(400, `Cannot save '${file.name}': not a plain file name.`);
  }
  const resolvedDir = path.resolve(dir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  return writeNew(resolvedDir, file.name, file.data);
}

function scopeOf(env: Readonly<Record<string, string | undefined>>): {
  projectId: string;
  sessionId?: string;
} {
  const projectId = env.PENGUIN_PROJECT_ID?.trim() || "default_project";
  const sessionId = env.PENGUIN_SESSION_ID?.trim() || "";
  return {
    projectId,
    ...(sessionId !== "" ? { sessionId } : {}),
  };
}

function basePath(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/multimodal-tools`;
}

function badInput(message: string): ToolsCliError {
  return new ToolsCliError(400, message);
}

function numberOption(value: OptionValue, flag: string): number | undefined {
  if (typeof value !== "string") return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw badInput(`${flag} takes a number.`);
  return n;
}

function readLocalAttachment(
  readFile: (filePath: string) => { name: string; data: Uint8Array },
  flag: string,
  value: OptionValue,
  mimeType: OptionValue,
): { data: string; mimeType: string } {
  if (typeof value !== "string") throw badInput(`${flag} names the local file to send.`);
  let loaded: { name: string; data: Uint8Array };
  try {
    loaded = readFile(value);
  } catch (err) {
    throw new ToolsCliError(
      1,
      `Could not read ${value}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const type = typeof mimeType === "string" ? mimeType : typeByName(loaded.name);
  if (type === undefined) throw badInput(`Name the type of ${loaded.name} with --mime-type.`);
  return { data: Buffer.from(loaded.data).toString("base64"), mimeType: type };
}

function readReferences(
  readFile: (filePath: string) => { name: string; data: Uint8Array },
  opts: Options,
): Array<{ data: string; mimeType: string } | { url: string }> {
  const list = (v: OptionValue) => (Array.isArray(v) ? v : []);
  return [
    ...list(opts.ref).map((value) => {
      let loaded: { name: string; data: Uint8Array };
      try {
        loaded = readFile(value);
      } catch (err) {
        throw new ToolsCliError(
          1,
          `Could not read ${value}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return {
        data: Buffer.from(loaded.data).toString("base64"),
        mimeType: typeByName(loaded.name) ?? "",
      };
    }),
    ...list(opts.refUrl).map((url) => ({ url })),
  ];
}

function requestBodyOf(
  readFile: (filePath: string) => { name: string; data: Uint8Array },
  op: Operation,
  operand: string[] | string | undefined,
  opts: Options,
  sessionId: string | undefined,
): Record<string, unknown> {
  const words = Array.isArray(operand) ? operand.join(" ") : operand;
  const str = (v: OptionValue) => (typeof v === "string" ? v : undefined);
  const body: Record<string, unknown> = {
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...(opts.detach === true ? { detach: true } : {}),
    ...(opts.detach !== true ? { waitMs: ATTACHED_WAIT_MS, includeFiles: true } : {}),
  };
  switch (op) {
    case "i2t":
      body.image = readLocalAttachment(readFile, "--image", opts.image, opts.mimeType);
      if (str(opts.prompt) !== undefined) body.text = str(opts.prompt)!;
      return body;
    case "s2t":
      body.audio = readLocalAttachment(readFile, "--audio", opts.audio, opts.mimeType);
      return body;
    case "fetch":
      if (words !== undefined) body.url = words;
      return body;
    default: {
      const count = numberOption(opts.count, "--count");
      const duration = numberOption(opts.duration, "--duration");
      const references = op === "t2i" || op === "t2v" ? readReferences(readFile, opts) : [];
      if (references.length > 0) body.references = references;
      if (words !== undefined) body.text = words;
      if (count !== undefined) body.count = count;
      if (duration !== undefined) body.duration = duration;
      if (str(opts.voice) !== undefined) body.voice = str(opts.voice)!;
      if (str(opts.aspectRatio) !== undefined) body.aspectRatio = str(opts.aspectRatio)!;
      if (str(opts.resolution) !== undefined) body.resolution = str(opts.resolution)!;
      return body;
    }
  }
}

function printRun(ctx: CliCommandContext<CliHostMessages>, record: RunRecord, json: boolean): void {
  if (json) {
    ctx.stdout.write(`${JSON.stringify(record)}\n`);
    return;
  }
  const blocks = [
    ...(record.text !== undefined ? [record.text] : []),
    ...(record.sources ?? []).map((s) => [s.title, s.url, s.content].join("\n")),
    ...record.files.map((f) => f.name),
  ];
  if (record.status === "running") blocks.push(record.id);
  if (blocks.length > 0) ctx.stdout.write(`${blocks.join("\n\n")}\n`);
}

function errorStatusAndMessage(err: unknown): { status: number; message: string } {
  if (err instanceof ToolsCliError) return { status: err.status, message: err.message };
  if (err instanceof ApiError) {
    return {
      status: err.status,
      message: err.detail !== "" ? err.detail : err.message,
    };
  }
  return { status: 500, message: err instanceof Error ? err.message : String(err) };
}

async function guarded(
  ctx: CliCommandContext<CliHostMessages>,
  body: () => Promise<void>,
): Promise<void> {
  try {
    await body();
  } catch (err) {
    const { status, message } = errorStatusAndMessage(err);
    ctx.stderr.write(`error: ${message}\n`);
    ctx.exit(status === 400 ? 2 : 1);
  }
}

function declareOperation(node: CommandNode, op: Operation, s: Strings): CommandNode {
  switch (op) {
    case "t2t":
      node.argument("<text...>", s.text);
      break;
    case "i2t":
      node
        .requiredOption("--image <file>", s.image)
        .option("--prompt <text>", s.question)
        .option("--mime-type <type>", s.mimeType);
      break;
    case "search":
      node.argument("<query...>", s.query).option("--count <n>", s.count);
      break;
    case "fetch":
      node.argument("<url>", s.url);
      break;
    case "t2i":
      node
        .argument("<prompt...>", s.prompt)
        .option("--aspect-ratio <ratio>", s.aspectRatio)
        .option("--resolution <size>", s.imageResolution)
        .option("--ref <file>", s.ref, collect, [])
        .option("--ref-url <url>", s.refUrl, collect, [])
        .option("--out <dir>", s.out);
      break;
    case "t2v":
      node
        .argument("<prompt...>", s.prompt)
        .option("--aspect-ratio <ratio>", s.aspectRatio)
        .option("--resolution <size>", s.videoResolution)
        .option("--duration <seconds>", s.duration)
        .option("--ref <file>", s.ref, collect, [])
        .option("--ref-url <url>", s.refUrl, collect, [])
        .option("--out <dir>", s.out);
      break;
    case "t2s":
      node
        .argument("<text...>", s.speech)
        .option("--voice <name>", s.voice)
        .option("--out <dir>", s.out);
      break;
    case "s2t":
      node.requiredOption("--audio <file>", s.audio).option("--mime-type <type>", s.mimeType);
      break;
  }
  return node.option("--json", s.json).option("--detach", s.detach);
}

/** The code half of `tools.<op>`. */
export function operationCliCommand(
  op: Operation,
  runtime: ToolsCliRuntime = {},
): CliCommandCode<CliHostMessages> {
  const readFile = runtime.readFile ?? defaultReadFile;
  const saveFile = runtime.saveFile ?? defaultSaveFile;
  const connect = runtime.connect ?? defaultConnect;
  return {
    register(command, ctx) {
      const s = stringsFor(ctx.messages.language);
      const takesOperand = op !== "i2t" && op !== "s2t";
      declareOperation(command as unknown as CommandNode, op, s).action(
        async (...args: unknown[]) => {
          const operand = takesOperand ? (args[0] as string[] | string) : undefined;
          const opts = (takesOperand ? args[1] : args[0]) as Options;
          await guarded(ctx, async () => {
            const { projectId, sessionId } = scopeOf(runtime.env ?? process.env);
            const json = opts.json === true;
            if (opts.detach === true && sessionId === undefined) {
              throw badInput(
                "--detach keeps the run in its Session: run the command inside a Session (PENGUIN_SESSION_ID).",
              );
            }
            const body = requestBodyOf(readFile, op, operand, opts, sessionId);
            const http = await connect(ctx.messages);
            const data = await http.requestJson<RunRouteResponse>(
              "POST",
              `${basePath(projectId)}/${op}/run`,
              body,
            );
            const { inlineFiles, ...record } = data;
            if (opts.detach === true) {
              printRun(ctx, record, json);
              return;
            }
            if (record.status === "running") {
              printRun(ctx, record, json);
              ctx.stderr.write(s.stillRunning(record.id));
              return;
            }
            const outDir = typeof opts.out === "string" ? opts.out : ".";
            for (const file of inlineFiles ?? []) {
              saveFile(outDir, {
                name: file.name,
                mimeType: file.mimeType,
                data: Buffer.from(file.data, "base64"),
              });
            }
            printRun(ctx, record, json);
          });
        },
      );
    },
  };
}

/** The code half of `tools.list`. */
export function listCliCommand(runtime: ToolsCliRuntime = {}): CliCommandCode<CliHostMessages> {
  const connect = runtime.connect ?? defaultConnect;
  return {
    register(command, ctx) {
      const s = stringsFor(ctx.messages.language);
      const zh = ctx.messages.language === "zh";
      (command as unknown as CommandNode)
        .option("--json", s.json)
        .action(async (...args: unknown[]) => {
          const opts = args[0] as Options;
          await guarded(ctx, async () => {
            const { projectId } = scopeOf(runtime.env ?? process.env);
            const http = await connect(ctx.messages);
            const { operations: ops } = await http.requestJson<{ operations: OperationView[] }>(
              "GET",
              `${basePath(projectId)}/operations`,
            );
            if (opts.json === true) {
              ctx.stdout.write(`${JSON.stringify(ops)}\n`);
              return;
            }
            const lines = ops.map((o) => {
              const model =
                o.model === undefined
                  ? s.noModel
                  : `${o.model.provider} / ${o.model.modelId}${o.via === "default" ? ` ${s.followsDefault}` : ""}`;
              return `${o.operation.padEnd(7)} ${(zh ? o.title.zh : o.title.en).padEnd(28)} ${model}`;
            });
            ctx.stdout.write(`${lines.join("\n")}\n`);
          });
        });
    },
  };
}

/** The code half of `tools.status`. */
export function statusCliCommand(runtime: ToolsCliRuntime = {}): CliCommandCode<CliHostMessages> {
  const saveFile = runtime.saveFile ?? defaultSaveFile;
  const connect = runtime.connect ?? defaultConnect;
  return {
    register(command, ctx) {
      const s = stringsFor(ctx.messages.language);
      (command as unknown as CommandNode)
        .argument("<id>", s.runId)
        .option("--out <dir>", s.statusOut)
        .option("--json", s.json)
        .action(async (...args: unknown[]) => {
          const id = args[0] as string;
          const opts = args[1] as Options;
          await guarded(ctx, async () => {
            const { projectId, sessionId } = scopeOf(runtime.env ?? process.env);
            const http = await connect(ctx.messages);
            const query =
              sessionId !== undefined ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
            const record = await http.requestJson<RunRecord>(
              "GET",
              `${basePath(projectId)}/runs/${encodeURIComponent(id)}${query}`,
            );
            if (
              record.status === "completed" &&
              typeof opts.out === "string" &&
              sessionId !== undefined
            ) {
              for (const file of record.files) {
                const bytes = await http.fetchBytes(
                  `${basePath(projectId)}/sessions/${encodeURIComponent(sessionId)}/files/${encodeURIComponent(file.name)}`,
                );
                saveFile(opts.out, {
                  name: file.name,
                  mimeType: file.mimeType,
                  data: bytes,
                });
              }
            }
            printRun(ctx, record, opts.json === true);
            if (record.status === "failed" || record.status === "cancelled") {
              ctx.stderr.write(`error: ${record.error ?? `The run ${record.status}.`}\n`);
              ctx.exit(1);
            }
          });
        });
    },
  };
}

/** The code half of `tools.cancel`. */
export function cancelCliCommand(runtime: ToolsCliRuntime = {}): CliCommandCode<CliHostMessages> {
  const connect = runtime.connect ?? defaultConnect;
  return {
    register(command, ctx) {
      const s = stringsFor(ctx.messages.language);
      (command as unknown as CommandNode)
        .argument("<id>", s.runId)
        .option("--json", s.json)
        .action(async (...args: unknown[]) => {
          const id = args[0] as string;
          const opts = args[1] as Options;
          await guarded(ctx, async () => {
            const { projectId, sessionId } = scopeOf(runtime.env ?? process.env);
            const http = await connect(ctx.messages);
            const query =
              sessionId !== undefined ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
            const record = await http.requestJson<RunRecord>(
              "DELETE",
              `${basePath(projectId)}/runs/${encodeURIComponent(id)}${query}`,
            );
            printRun(ctx, record, opts.json === true);
          });
        });
    },
  };
}
