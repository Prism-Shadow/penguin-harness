/**
 * read_file — file reading tool, a builtin tool implementation (BuiltinTool): a text file as
 * a numbered window, an image as image content or as a vision model's description.
 *
 * Text files come back in `cat -n` style (line number, tab, content), so the model can quote
 * exact lines back to edit_file. Relative paths resolve against the Workspace; absolute
 * paths are allowed (tools run with the user's full permissions, same as the shell tool). An
 * optional 1-based `offset` and a `limit` (default 2000 lines) form a window for paging
 * through long files.
 *
 * Images (png/jpeg/gif/webp, ≤5MB; `file_path` may also be an http(s) URL, which is only ever
 * an image source) take the image branch by magic number or extension and are loaded through
 * image-source.ts, where the format is decided by the bytes (magic number) alone — anything
 * else is refused with a hint to convert it first. What happens next is decided by the
 * injected `services.visionDescriber`, present exactly when the session model does not
 * accept images:
 * - absent (the session model views images): yields a one-line `image/png, 123.4 kB` delta and
 *   returns the image via `ToolResult.images` for Environment to attach (a single streaming
 *   delta carries it whole before stop, and the complete `tool_call_output` carries it again);
 * - present: the image and the caller's `prompt` (default: a detailed description; only a
 *   text-only model is handed the argument, see selectBuiltinToolsForModel) go in one
 *   one-off request to the Project's `vision_model`, whose text deltas stream back as this
 *   tool's own output; nothing of that request (thinking, token_usage) leaks into the parent
 *   session stream. Some providers flatly 400 on a tool_result carrying an image, which is why
 *   a text-only session never gets the image itself. A describer without a model
 *   (`modelId: null`) ends with a fatal explanation asking the user to configure one.
 *
 * Robustness properties:
 * - **Bounded read**: a text file is scanned incrementally through a file handle, never loaded
 *   whole — a multi-GB log cannot balloon the process. A hard scan cap (8MB) turns
 *   pathological requests (offsets deeper than the cap, files with no newlines) into a
 *   clean failure with guidance; a window that already produced lines when the cap hits is
 *   returned as a partial result with a lower-bound line count instead.
 * - **Self-budgeted output**: the rendered window is trimmed to the tool's own
 *   maxOutputLength before Environment's front-keep truncation could cut the trailing
 *   continuation note — the note (and the shown range it reports) always survives.
 * - Overlong single lines are truncated with a marker; CRLF files display without the `\r`
 *   and get an explicit note; binary content that is not a supported image (NUL bytes) is
 *   rejected with advice; the secret stores (.vault.toml / .project_config.toml) are refused
 *   outright.
 *
 * Division of responsibility with Environment (see environment.ts): a text read yields the
 * whole numbered listing as one delta; failures (missing file, directory, binary content,
 * scan cap, unsupported or oversized image, vision request failure) are explanatory text
 * finalized as `failed`; anything unexpected that still throws is caught by Environment and
 * likewise finalized as failed. If interrupted, only reports `aborted` — the interruption
 * note is appended by Environment.
 * Docs: /docs/tools § "File tools".
 */
import { modelVisiblePath } from "../../internal/model-visible-path.js";
import { secretStoreHit } from "../../internal/protected-paths.js";
import path from "node:path";
import { describeFsError, errorCode, localFsPort } from "./fs-port.js";
import type { FsPort } from "./fs-port.js";
import { imageUrlMessage, partialToolCallOutput, userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type {
  EnvironmentServices,
  LLMInterface,
  LLMOutcome,
  ToolDefinitionConfig,
  VisionDescriberService,
} from "../../interfaces/index.js";
import { formatSize, isHttpUrl, loadImage, looksLikeImageFile } from "./image-source.js";
import { missingPathHint } from "./path-hint.js";
import { describeArgumentError } from "./tool-arguments.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import { READ_FILE_OUTPUT_SCHEMA } from "../../codemode/catalog.js";

/** Tool name constant (used only within this tool module, never exposed to Environment). */
export const READ_FILE_NAME = "read_file";

/** Default max number of lines returned per call (overridable via the `limit` argument). */
export const DEFAULT_READ_FILE_LIMIT = 2000;

/** Max characters kept of a single line; the rest is replaced by a truncation marker. */
export const MAX_LINE_LENGTH = 2000;

/** Hard cap on bytes scanned per call: beyond it the tool stops instead of grinding through a huge file. */
export const READ_FILE_SCAN_CAP_BYTES = 8 * 1024 * 1024;

/** Question put to the vision model when an image is read on a text-only session without a caller `prompt`. */
export const DEFAULT_IMAGE_PROMPT =
  "Describe this image in detail, including any visible text, numbers, UI elements and layout.";

/** Bytes read per file-handle read (scan granularity; also the abort-signal check interval). */
const CHUNK_BYTES = 256 * 1024;

/** Per-line byte retention cap: at 4 bytes/char worst-case UTF-8 this always decodes to >= MAX_LINE_LENGTH chars, so char truncation stays exact. */
const LINE_BYTE_CAP = MAX_LINE_LENGTH * 4;

/** Output-budget headroom reserved for the trailing notes (continuation / CRLF), so they survive self-budget trimming. */
const NOTE_RESERVE = 256;

/** Fallback output budget when the definition carries no maxOutputLength (mirrors the default config entry). */
const DEFAULT_OUTPUT_BUDGET = 64000;

/**
 * Told to a text-only session whose Project names no usable vision model: the model is asked
 * to have the user pick one, since nothing else can make the image readable.
 */
const NO_VISION_MODEL_MESSAGE =
  "No vision model is configured for this project. The current model does not accept " +
  "images; ask the user to pick a vision model in the model settings (vision_model) " +
  "to enable image reading.";

/** Renders one `cat -n` style line: 6-column right-aligned line number, tab, content. */
export function numberedLine(lineNo: number, content: string): string {
  const capped =
    content.length > MAX_LINE_LENGTH
      ? `${content.slice(0, MAX_LINE_LENGTH)}… [line truncated]`
      : content;
  return `${String(lineNo).padStart(6)}\t${capped}`;
}

/** Coerces a count argument (offset/limit): numbers and numeric strings are accepted; anything else is rejected. */
function coerceCount(
  value: unknown,
  fallback: number,
): { ok: true; value: number } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value: fallback };
  if (typeof value === "number" && Number.isFinite(value)) {
    return { ok: true, value: Math.floor(value) };
  }
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return { ok: true, value: Math.floor(n) };
  }
  return { ok: false };
}

/** Result of the bounded window scan. */
interface ScanOutcome {
  /** Decoded window lines (trailing \r already stripped), in order starting at `offset`. */
  lines: string[];
  endings: string[];
  /** Total line count — exact when `totalKnown`, otherwise a lower bound (lines seen before the scan cap). */
  total: number;
  totalKnown: boolean;
  /** Whether any CRLF (\r\n) line ending was seen in the scanned range. */
  sawCRLF: boolean;
  /** Whether a NUL byte was seen (binary content). */
  binary: boolean;
  /** Scan cap hit before the window produced any line: the request cannot be served. */
  capBeforeWindow: boolean;
  aborted: boolean;
}

/**
 * Incremental windowed scan: reads the file in chunks through a file handle, splitting on
 * `\n` at the byte level (always safe in UTF-8), storing only lines inside
 * [offset, offset+limit-1] (each retained up to LINE_BYTE_CAP bytes) and counting the rest.
 * After the window fills, it keeps counting lines until EOF or the scan cap so the
 * continuation note can report an exact total when cheap and a lower bound otherwise.
 */
async function scanWindow(
  filePath: string,
  offset: number,
  limit: number,
  fs: FsPort,
  signal?: AbortSignal,
): Promise<ScanOutcome> {
  const end = offset + limit - 1;
  const out: ScanOutcome = {
    lines: [],
    endings: [],
    total: 0,
    totalKnown: false,
    sawCRLF: false,
    binary: false,
    capBeforeWindow: false,
    aborted: false,
  };
  let completedLines = 0; // Lines terminated by \n so far
  let currentHasBytes = false; // Whether the in-progress line has any content
  let currentParts: Buffer[] = []; // Retained bytes of the in-progress line (window lines only)
  let currentBytes = 0;
  let scanned = 0;

  const inWindow = (): boolean => completedLines + 1 >= offset && completedLines + 1 <= end;

  const appendRun = (buf: Buffer, from: number, to: number): void => {
    if (currentBytes >= LINE_BYTE_CAP) return; // Overlong line: keep only the head (display truncates anyway)
    const take = Math.min(LINE_BYTE_CAP - currentBytes, to - from);
    currentParts.push(Buffer.from(buf.subarray(from, from + take)));
    currentBytes += take;
  };

  const finishLine = (ending: string): void => {
    if (inWindow()) {
      let text = Buffer.concat(currentParts).toString("utf8");
      if (text.endsWith("\r")) text = text.slice(0, -1);
      out.lines.push(text);
      out.endings.push(ending);
    }
    completedLines += 1;
    currentParts = [];
    currentBytes = 0;
    currentHasBytes = false;
  };

  let prevByte = -1; // For CRLF detection across chunk boundaries
  for (;;) {
    if (signal?.aborted) {
      out.aborted = true;
      return out;
    }
    const toRead = Math.min(CHUNK_BYTES, READ_FILE_SCAN_CAP_BYTES - scanned);
    if (toRead <= 0) {
      // Scan cap: with no window line produced the request cannot be served (fails with
      // guidance); with a partial window, return it plus a lower-bound total.
      out.capBeforeWindow = out.lines.length === 0;
      out.total = completedLines + (currentHasBytes ? 1 : 0);
      return out;
    }
    // One chunk per round trip through the port: a confined Session reads through its
    // sandboxed helper, so the loop asks for a range rather than holding a descriptor.
    const chunk = await fs.readRange(filePath, scanned, toRead);
    const bytesRead = chunk.length;
    if (bytesRead === 0) {
      // EOF: a final line without a trailing newline still counts.
      if (currentHasBytes) finishLine("");
      out.total = completedLines;
      out.totalKnown = true;
      return out;
    }
    scanned += bytesRead;
    let from = 0;
    for (let i = 0; i < bytesRead; i += 1) {
      const b = chunk[i]!;
      if (b === 0) {
        out.binary = true;
        return out;
      }
      if (b === 0x0a) {
        if (prevByte === 0x0d) out.sawCRLF = true;
        if (i > from) {
          currentHasBytes = true;
          if (inWindow()) appendRun(chunk, from, i);
        }
        finishLine(prevByte === 0x0d ? "\r\n" : "\n");
        from = i + 1;
      }
      prevByte = b;
    }
    if (from < bytesRead) {
      currentHasBytes = true;
      if (inWindow()) appendRun(chunk, from, bytesRead);
    }
  }
}

/** A describer that can actually describe: the Project names a vision model and the service builds its LLM. */
interface ConfiguredDescriber {
  modelId: string;
  createLLM: () => LLMInterface;
}

function configuredDescriber(describer: VisionDescriberService): ConfiguredDescriber | null {
  return describer.modelId !== null && describer.createLLM !== undefined
    ? { modelId: describer.modelId, createLLM: describer.createLLM }
    : null;
}

/**
 * The image branch: loads and validates the image, then either returns it as image content
 * (no describer: the session model views images) or streams the vision model's answer to
 * `prompt` as text (describer present: the session model is text-only).
 */
async function* readImageSource(
  source: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  describer: VisionDescriberService | undefined,
  delta: (output: string) => AmspRecord,
): AsyncGenerator<AmspRecord, ToolResult | void> {
  const { signal } = ctx;
  const fs = ctx.fs ?? localFsPort;

  // CodeMode projection (PRFC-0044 §3.5 / §4.5): only probe and validate the image format,
  // returning `{ kind: "image", mimeType }` without base64 injection or visionDescriber calls.
  if (ctx.projection === "codemode") {
    if (isHttpUrl(source) && describer !== undefined && configuredDescriber(describer) === null) {
      yield delta(NO_VISION_MODEL_MESSAGE);
      return {
        status: "fatal",
        error: { code: "no_vision_model", message: NO_VISION_MODEL_MESSAGE },
      };
    }
    const res = await loadImage(source, ctx.workspaceDir, signal, fs, fs.sandboxed);
    if (!res.ok) {
      if (res.reason === "aborted") return { status: "aborted" };
      yield delta(res.message);
      return {
        status: "fatal",
        error: { code: res.reason, message: res.message },
      };
    }
    yield delta(`${res.mime}, ${formatSize(res.bytes.length)}`);
    return {
      status: "completed",
      structured: {
        kind: "image",
        mimeType: res.mime,
      },
    };
  }

  let proxy: ConfiguredDescriber | null = null;
  if (describer !== undefined) {
    proxy = configuredDescriber(describer);
    if (proxy === null) {
      // Checked before loading: an unreadable image is not what stands between this session
      // and image reading, the missing vision model is.
      yield delta(NO_VISION_MODEL_MESSAGE);
      return {
        status: "fatal",
        error: { code: "no_vision_model", message: NO_VISION_MODEL_MESSAGE },
      };
    }
  }

  const res = await loadImage(source, ctx.workspaceDir, signal, fs, fs.sandboxed);
  if (!res.ok) {
    if (res.reason === "aborted") return { status: "aborted" };
    yield delta(res.message);
    return {
      status: "fatal",
      error: { code: res.reason, message: res.message },
    };
  }
  const dataUrl = `data:${res.mime};base64,${res.bytes.toString("base64")}`;

  if (proxy === null) {
    // The session model views images: a brief one-line description as the text delta (both
    // in the streaming and complete message), the image itself via the return value for
    // Environment to attach.
    yield delta(`${res.mime}, ${formatSize(res.bytes.length)}`);
    return {
      images: [dataUrl],
      structured: {
        kind: "image",
        mimeType: res.mime,
      },
    };
  }

  const prompt =
    typeof args["prompt"] === "string" && args["prompt"].trim().length > 0
      ? args["prompt"]
      : DEFAULT_IMAGE_PROMPT;

  // One-off vision model request: prompt + image are merged into a single user message; its
  // text deltas (partial_text delta) are forwarded in real time as this tool's own output
  // delta — the description streams out piece by piece, not buffered as a whole. Partial
  // concatenation == the full message (see generative-model.ts), so the full text is not
  // forwarded again; other messages like thinking/token_usage are ignored, never leaked into
  // the parent session.
  const llm = proxy.createLLM();
  const gen = llm.streamGenerate({
    newMessages: [userText(prompt), imageUrlMessage(dataUrl)],
    ...(signal ? { signal } : {}),
  });
  yield delta(`${res.mime}, ${formatSize(res.bytes.length)} — described by ${proxy.modelId}:\n`);
  let streamedAny = false;
  let outcome: LLMOutcome | undefined;
  for (;;) {
    const step = await gen.next();
    if (step.done) {
      outcome = step.value;
      break;
    }
    const p = step.value.payload as { type?: string; event_type?: string; text?: string };
    if (p.type === "partial_text" && p.event_type === "delta" && p.text) {
      streamedAny = true;
      yield delta(p.text);
    }
  }
  if (signal?.aborted) return { status: "aborted" };
  // A description stopped at its output cap is still the text that streamed: the model reads
  // what arrived.
  if (!outcome || (outcome.status !== "completed" && outcome.errorCode !== "output_truncated")) {
    const detail =
      outcome && "errorMessage" in outcome && outcome.errorMessage
        ? `: ${outcome.errorMessage}`
        : "";
    const errMsg = `${streamedAny ? "\n" : ""}Vision model (${proxy.modelId}) request ${outcome?.status ?? "failed"}${detail}`;
    yield delta(errMsg);
    return {
      status: "fatal",
      error: { code: "vision_failed", message: errMsg.trim() },
    };
  }
  if (!streamedAny) yield delta("[vision model returned no text]");
  return {
    structured: {
      kind: "image",
      mimeType: res.mime,
    },
  };
}

/**
 * read_file builtin tool: resolves the path against the Workspace, then reads it as a text
 * window or — for an image (or an http(s) URL) — through the image branch above.
 * `definition` is overridden by Environment at construction time with the same-named entry
 * from ToolConfig (description/arguments/permissions/limits). `services.visionDescriber`,
 * when injected, marks the session model as text-only and supplies the proxy reader.
 */
export function createReadFileTool(
  definition: ToolDefinitionConfig,
  services?: EnvironmentServices,
): BuiltinTool {
  const describer = services?.visionDescriber;
  const enrichedDefinition: ToolDefinitionConfig = {
    ...definition,
    outputSchema: definition.outputSchema ?? READ_FILE_OUTPUT_SCHEMA,
    sequential: definition.sequential ?? false,
  };
  return {
    name: enrichedDefinition.name,
    definition: enrichedDefinition,
    async *execute(
      args: Record<string, unknown>,
      ctx: ToolExecutionContext,
    ): AsyncGenerator<AmspRecord, ToolResult | void> {
      const { toolCallId, signal } = ctx;
      const delta = (output: string): AmspRecord =>
        partialToolCallOutput({ eventType: "delta", output, toolCallId });

      const filePath = args["file_path"];
      if (typeof filePath !== "string" || filePath.length === 0) {
        const message = describeArgumentError(definition, args, {
          argument: "file_path",
          kind: "missing",
        });
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      const offsetArg = coerceCount(args["offset"], 1);
      if (!offsetArg.ok) {
        const message = describeArgumentError(definition, args, {
          argument: "offset",
          kind: "invalid",
          detail: `expected a number (got ${JSON.stringify(args["offset"])})`,
        });
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      const offset = Math.max(1, offsetArg.value);
      const limitArg = coerceCount(args["limit"], DEFAULT_READ_FILE_LIMIT);
      if (!limitArg.ok || limitArg.value <= 0) {
        const message = describeArgumentError(definition, args, {
          argument: "limit",
          kind: "invalid",
          detail: `expected a positive number (got ${JSON.stringify(args["limit"])})`,
        });
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      const limit = limitArg.value;

      // A URL is only ever an image source: no path resolution, no text window. It is
      // fetched through the Session's port, so a confined Session's network level holds.
      if (isHttpUrl(filePath)) {
        return yield* readImageSource(filePath, args, ctx, describer, delta);
      }

      const resolved = path.resolve(ctx.workspaceDir, filePath);
      // Every file-system effect goes through the Session's port: its sandboxed helper
      // when the Session is confined, this process otherwise (see fs-port.ts).
      const fs = ctx.fs ?? localFsPort;
      const { sandboxed } = fs;
      // Secret stores are refused by name: read_file is auto-approved under read-only
      // approval, so it needs its own guard (aligned with the system prompt's ban).
      // secretStoreHit resolves symlinks and compares case-insensitively — the lexical
      // basename alone is bypassable via ".VAULT.TOML" (case-insensitive filesystems) or
      // a symlink pointing at the store.
      const dataRoot = services?.codemodeExecutor?.dataRoot;
      const secretHit = await secretStoreHit(
        resolved,
        dataRoot === undefined ? undefined : { dataRoot },
      );
      if (secretHit !== null) {
        const message = `Refusing to read "${filePath}": ${secretHit} holds the user's secrets and must never enter the conversation.`;
        yield delta(message);
        return { status: "fatal", error: { code: "protected_path", message } };
      }

      let size: number;
      try {
        const st = await fs.stat(resolved);
        if (st.isDirectory) {
          const message = `Cannot read "${filePath}": it is a directory. Pass the path of a file inside it.`;
          yield delta(message);
          return { status: "fatal", error: { code: "is_directory", message } };
        }
        size = st.size;
      } catch (err) {
        if (signal?.aborted) return { status: "aborted" };
        const code = errorCode(err);
        // ENOTDIR is the same mistake seen one segment later (a file used as a directory),
        // so it gets the same diagnosis instead of a raw errno message.
        if (code === "ENOENT" || code === "ENOTDIR") {
          const hint = await missingPathHint(resolved, fs);
          const message = `File not found: "${filePath}". Absolute paths are supported; relative paths resolve against the workspace (${modelVisiblePath(ctx.workspaceDir)}).${hint}`;
          yield delta(message);
          return { status: "fatal", error: { code: "not_found", message } };
        } else {
          const message = `Failed to read "${filePath}": ${describeFsError(err, sandboxed)}`;
          yield delta(message);
          return { status: "fatal", error: { code: code ?? "read_failed", message } };
        }
      }
      if (signal?.aborted) return { status: "aborted" };
      if (size === 0) {
        yield delta(`"${filePath}" is an empty file (0 lines).`);
        return {
          structured: {
            kind: "text",
            content: "",
            truncated: false,
          },
        };
      }

      // Images take the image branch whatever offset/limit say; everything else is text.
      if (await looksLikeImageFile(resolved, fs)) {
        return yield* readImageSource(filePath, args, ctx, describer, delta);
      }

      let scan: ScanOutcome;
      try {
        scan = await scanWindow(resolved, offset, limit, fs, signal);
      } catch (err) {
        if (signal?.aborted) return { status: "aborted" };
        const message = `Failed to read "${filePath}": ${describeFsError(err, sandboxed)}`;
        yield delta(message);
        return { status: "fatal", error: { code: errorCode(err) ?? "read_failed", message } };
      }
      if (scan.aborted || signal?.aborted) return { status: "aborted" };
      if (scan.binary) {
        const message = `"${filePath}" looks like a binary file (contains NUL bytes) and is not a supported image (png/jpeg/gif/webp). Use shell commands to inspect it.`;
        yield delta(message);
        return { status: "fatal", error: { code: "binary_file", message } };
      }
      if (scan.capBeforeWindow) {
        const mb = Math.round(READ_FILE_SCAN_CAP_BYTES / (1024 * 1024));
        const message =
          `Stopped after scanning ${mb} MB of "${filePath}" without reaching the requested window ` +
          `(scanned ${scan.total} line${scan.total === 1 ? "" : "s"}). The offset is too deep or the file has extremely long ` +
          `lines — use shell commands (e.g. sed -n '${offset},${offset + limit - 1}p') for this file.`;
        yield delta(message);
        return { status: "fatal", error: { code: "scan_cap_exceeded", message } };
      }
      if (scan.totalKnown && offset > scan.total) {
        const message = `Offset ${offset} is past the end of "${filePath}" (${scan.total} line${scan.total === 1 ? "" : "s"} total).`;
        yield delta(message);
        return { status: "fatal", error: { code: "offset_out_of_range", message } };
      }

      // Render the window, self-budgeted below the tool's output cap so the trailing notes
      // are never cut by Environment's front-keep truncation.
      const budget =
        definition.maxOutputLength !== undefined && definition.maxOutputLength > 0
          ? definition.maxOutputLength
          : DEFAULT_OUTPUT_BUDGET;
      const contentBudget = Math.max(1, budget - NOTE_RESERVE);
      const rows: string[] = [];
      const rawRows: string[] = [];
      let used = 0;
      let shownEnd = offset - 1;
      let budgetTrimmed = false;
      let lineTruncated = false;
      for (let i = 0; i < scan.lines.length; i += 1) {
        const rawLine = scan.lines[i]!;
        const cappedRawLine =
          rawLine.length > MAX_LINE_LENGTH
            ? `${rawLine.slice(0, MAX_LINE_LENGTH)}… [line truncated]`
            : rawLine;
        const row = numberedLine(offset + i, rawLine);
        const cost = row.length + (rows.length > 0 ? 1 : 0);
        if (used + cost > contentBudget) {
          if (rows.length === 0) {
            // Even the first row overflows a (tiny custom) budget: hard-cut it so the notes survive.
            rows.push(row.slice(0, contentBudget));
            rawRows.push(cappedRawLine.slice(0, contentBudget));
            shownEnd = offset + i;
          }
          budgetTrimmed = true;
          break;
        }
        if (rawLine.length > MAX_LINE_LENGTH) {
          lineTruncated = true;
        }
        used += cost;
        rows.push(row);
        rawRows.push(cappedRawLine + scan.endings[i]);
        shownEnd = offset + i;
      }

      const moreRemains = budgetTrimmed || !scan.totalKnown || shownEnd < scan.total;
      if (scan.sawCRLF) rows.push("(file uses CRLF line endings)");
      if (moreRemains) {
        const trimmedInfix = budgetTrimmed ? " (output limit reached)" : "";
        const totalPart = scan.totalKnown
          ? `file has ${scan.total} lines total`
          : `file has more than ${scan.total} lines`;
        rows.push(
          `[${totalPart}; showing ${offset}-${shownEnd}${trimmedInfix} — call again with offset to continue]`,
        );
      }
      yield delta(rows.join("\n"));
      return {
        structured: {
          kind: "text",
          content: rawRows.join(""),
          truncated: moreRemains || lineTruncated,
          ...(moreRemains ? { nextOffset: shownEnd + 1 } : {}),
        },
      };
    },
  };
}
