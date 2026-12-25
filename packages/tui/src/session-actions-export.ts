/**
 * Local clipboard copy (`/copy`) and safe, secret-redacted Markdown/HTML transcript export
 * (`/export`) helpers for TUI session actions.
 */
import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { shortSessionId } from "@prismshadow/penguin-server/cli";
import type { ToolCallEntry, TranscriptEntry } from "@prismshadow/penguin-cli-runtime/transcript";
import { formatToolSummary } from "./projection.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./screen/sanitize.js";
import type { ScreenLocale } from "./screen/types.js";

const CLIPBOARD_TIMEOUT_MS = 5_000;
const MAX_AUTO_SUFFIX = 99;
const MAX_EXPORT_TOOL_OUTPUT_CHARS = 8_000;
const WINDOWS_UTF8_CLIPBOARD_SCRIPT =
  "[Console]::InputEncoding = [System.Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())";

interface ClipboardCommand {
  readonly command: string;
  readonly args: readonly string[];
}

/** Edge-level runtime seams for platform clipboard invocation (used by tests without module mocks). */
export interface ClipboardRuntime {
  readonly platform?: NodeJS.Platform;
  readonly env?: NodeJS.ProcessEnv;
  readonly spawn?: (
    command: string,
    args: readonly string[],
    options: SpawnSyncOptions,
  ) => SpawnSyncReturns<string | Buffer>;
}

export type ClipboardResult =
  | { readonly ok: true; readonly tool: string }
  | { readonly ok: false; readonly reason: "unavailable" | "failed"; readonly detail?: string };

/**
 * Extracts the latest visible root assistant response from `Transcript.entries`.
 * Collects adjacent root `assistant_text` blocks of the final reply segment while skipping
 * hidden thinking blocks, tool calls, user prompts, and nested subagent entries.
 */
export function extractLatestAssistantResponse(entries: readonly TranscriptEntry[]): string | null {
  const parts: string[] = [];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i]!;
    if (entry.kind === "assistant_text") {
      if (entry.origin && entry.origin.length > 0) continue;
      const text = sanitizeMultiline(entry.displayText).trim();
      if (text.length > 0) parts.push(text);
      continue;
    }
    if (parts.length > 0) {
      if (entry.kind === "thinking") continue;
      break;
    }
  }
  if (parts.length === 0) return null;
  return parts.reverse().join("\n\n");
}

function clipboardCandidates(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  text: string,
): ClipboardCommand[] {
  if (platform === "darwin") {
    return [{ command: "pbcopy", args: [] }];
  }
  if (platform === "win32") {
    const ps: ClipboardCommand = {
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_UTF8_CLIPBOARD_SCRIPT],
    };
    const clip: ClipboardCommand = { command: "clip.exe", args: [] };
    return /[^\x00-\x7f]/.test(text) ? [ps, clip] : [clip, ps];
  }

  const wayland: ClipboardCommand = { command: "wl-copy", args: [] };
  const xclip: ClipboardCommand = { command: "xclip", args: ["-selection", "clipboard"] };
  const xsel: ClipboardCommand = { command: "xsel", args: ["--clipboard", "--input"] };
  const candidates: ClipboardCommand[] = env.WAYLAND_DISPLAY
    ? [wayland, xclip, xsel]
    : [xclip, xsel, wayland];
  if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) {
    candidates.push({ command: "clip.exe", args: [] });
  }
  return candidates;
}

/**
 * Copies `text` to the local OS clipboard by piping UTF-8 bytes directly to platform binaries
 * with `shell: false` (never interpolating `text` into a command line or shell).
 */
export function copyTextToClipboard(text: string, runtime: ClipboardRuntime = {}): ClipboardResult {
  const platform = runtime.platform ?? process.platform;
  const env = runtime.env ?? process.env;
  const runSpawn = runtime.spawn ?? spawnSync;
  const candidates = clipboardCandidates(platform, env, text);

  let lastFailure: string | undefined;
  let sawInstalledTool = false;

  for (const candidate of candidates) {
    const result = runSpawn(candidate.command, candidate.args, {
      input: text,
      encoding: "utf8",
      stdio: ["pipe", "ignore", "ignore"],
      timeout: CLIPBOARD_TIMEOUT_MS,
      shell: false,
      env,
    });

    const errCode = (result.error as NodeJS.ErrnoException | undefined)?.code;
    if (errCode === "ENOENT") continue;

    sawInstalledTool = true;
    if (!result.error && !result.signal && result.status === 0) {
      return { ok: true, tool: candidate.command };
    }
    if (result.error) {
      lastFailure = `${candidate.command}: ${result.error.message}`;
    } else if (result.signal) {
      lastFailure = `${candidate.command}: terminated by signal ${result.signal}`;
    } else {
      lastFailure = `${candidate.command}: exit code ${String(result.status ?? "unknown")}`;
    }
  }

  if (!sawInstalledTool) {
    return { ok: false, reason: "unavailable" };
  }
  return {
    ok: false,
    reason: "failed",
    ...(lastFailure !== undefined ? { detail: lastFailure } : {}),
  };
}

const PEM_PRIVATE_KEY_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const KNOWN_TOKEN_RE =
  /\b(?:penguin_[A-Za-z0-9_-]{20,}|sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{30,}|(?:AKIA|ASIA)[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{10,}|(?:hf|npm)_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g;
const AUTH_HEADER_RE =
  /((?:authorization|proxy-authorization|x-api-key|api-key|x-auth-token)\s*:\s*)(?:(?:bearer|basic|token)\s+)?([^\s'"`,;\r\n]{6,})/gi;
const COOKIE_HEADER_RE = /(\b(?:set-cookie|cookie)\s*:\s*)([^\r\n]+)/gi;
const BEARER_TOKEN_RE = /(\bBearer\s+)([A-Za-z0-9._~+/=-]{16,})/gi;
const URL_CREDENTIAL_RE = /(https?:\/\/[^/\s:@]+:)([^@\s/]+)(@)/gi;
const SECRET_ASSIGNMENT_RE =
  /((?:["']?[A-Z0-9_-]*(?:API_?KEY|AUTH_?TOKEN|ACCESS_?TOKEN|REFRESH_?TOKEN|PRIVATE_?KEY|CLIENT_?SECRET|SECRET_?KEY|PASSWORD|PASSWD|SESSION_?COOKIE|PENGUIN_?TOKEN)["']?)\s*(?:=|:)\s*)(?:(["'])([^"'\r\n]{6,})\2|([^\s"'`,;}\]\r\n]{6,}))/gi;

function isPlaceholderValue(value: string): boolean {
  return (
    value === "[REDACTED]" ||
    value.startsWith("${") ||
    (value.startsWith("<") && value.endsWith(">")) ||
    /^[*xX]+$/.test(value)
  );
}

/** Scrubs common credentials, tokens, private keys, and URL passwords from exported text. */
export function redactSecrets(text: string): string {
  let out = sanitizeMultiline(text);
  out = out.replace(PEM_PRIVATE_KEY_RE, "[REDACTED PRIVATE KEY]");
  out = out.replace(KNOWN_TOKEN_RE, "[REDACTED]");
  out = out.replace(AUTH_HEADER_RE, (full, prefix: string, value: string) =>
    isPlaceholderValue(value) ? full : `${prefix}[REDACTED]`,
  );
  out = out.replace(COOKIE_HEADER_RE, (full, prefix: string, value: string) =>
    isPlaceholderValue(value.trim()) ? full : `${prefix}[REDACTED]`,
  );
  out = out.replace(BEARER_TOKEN_RE, (full, prefix: string, value: string) =>
    isPlaceholderValue(value) ? full : `${prefix}[REDACTED]`,
  );
  out = out.replace(URL_CREDENTIAL_RE, "$1[REDACTED]$3");
  out = out.replace(
    SECRET_ASSIGNMENT_RE,
    (
      full,
      prefix: string,
      quote: string | undefined,
      quotedVal: string | undefined,
      unquotedVal: string | undefined,
    ) => {
      const value = quotedVal ?? unquotedVal ?? "";
      if (isPlaceholderValue(value)) return full;
      return quote ? `${prefix}${quote}[REDACTED]${quote}` : `${prefix}[REDACTED]`;
    },
  );
  return out;
}

export type ExportFormat = "md" | "html";

export interface TranscriptExportInput {
  readonly entries: readonly TranscriptEntry[];
  readonly locale: ScreenLocale;
  readonly sessionId?: string;
  readonly title?: string;
  readonly agentId: string;
  readonly modelLabel: string;
  readonly includeThinking: boolean;
  readonly exportedAt: Date;
}

interface ExportBlock {
  readonly kind: "user" | "assistant" | "thinking" | "tool" | "notice";
  readonly heading?: string;
  readonly body: string;
  readonly status?: string;
  readonly output?: string;
}

function formatToolStatusLabel(entry: ToolCallEntry, locale: ScreenLocale): string {
  const isZh = locale === "zh";
  if (entry.decision === "forbidden") return isZh ? "已禁止" : "forbidden";
  if (entry.decision === "deny") return isZh ? "已拒绝" : "denied";
  if (entry.outputComplete) {
    if (entry.outputStatus === "fatal") return isZh ? "失败" : "error";
    if (entry.outputStatus === "aborted") return isZh ? "已中止" : "aborted";
    return isZh ? "完成" : "done";
  }
  return isZh ? "进行中" : "running";
}

function boundExportOutput(raw: string): string {
  const clean = redactSecrets(raw).trimEnd();
  if (clean.length <= MAX_EXPORT_TOOL_OUTPUT_CHARS) return clean;
  return `${clean.slice(0, MAX_EXPORT_TOOL_OUTPUT_CHARS)}\n… [truncated]`;
}

/** Collects user-visible, secret-redacted blocks from `Transcript.entries` for export. */
export function collectVisibleExportBlocks(
  entries: readonly TranscriptEntry[],
  opts: { readonly locale: ScreenLocale; readonly includeThinking: boolean },
): ExportBlock[] {
  const isZh = opts.locale === "zh";
  const blocks: ExportBlock[] = [];

  for (const entry of entries) {
    switch (entry.kind) {
      case "user_text": {
        if (entry.sender === "harness") break;
        const body = redactSecrets(entry.text).trim();
        if (body.length > 0) blocks.push({ kind: "user", body });
        break;
      }
      case "user_steering": {
        const body = redactSecrets(entry.text).trim();
        const images =
          entry.images && entry.images.length > 0
            ? entry.images.map(() => (isZh ? "[图片]" : "[image]")).join(" ")
            : "";
        const combined = [body, images].filter((p) => p.length > 0).join("\n");
        if (combined.length > 0) {
          blocks.push({
            kind: "user",
            heading: isZh ? "用户（插话）" : "User (steering)",
            body: combined,
          });
        }
        break;
      }
      case "user_image":
        blocks.push({ kind: "user", body: isZh ? "[图片]" : "[image]" });
        break;
      case "thinking": {
        if (!opts.includeThinking) break;
        const body = redactSecrets(entry.text).trim();
        if (body.length > 0) blocks.push({ kind: "thinking", body });
        break;
      }
      case "assistant_text": {
        const body = redactSecrets(entry.displayText).trim();
        if (body.length > 0) blocks.push({ kind: "assistant", body });
        break;
      }
      case "tool_call": {
        if (entry.approvalPending) break;
        const name = sanitizeSingleLine(entry.name || entry.tag);
        const summary = formatToolSummary(entry.name, entry.preview);
        const heading = summary ? `${name} ${redactSecrets(summary)}` : name;
        const output = entry.output.trim().length > 0 ? boundExportOutput(entry.output) : undefined;
        blocks.push({
          kind: "tool",
          heading,
          status: formatToolStatusLabel(entry, opts.locale),
          body: "",
          ...(output !== undefined ? { output } : {}),
        });
        break;
      }
      case "compaction": {
        if (entry.running) break;
        const text = isZh ? `上下文压缩完成（${entry.mode}）` : `Context compacted (${entry.mode})`;
        blocks.push({ kind: "notice", body: text });
        break;
      }
      case "model_switch": {
        const prev =
          entry.prevProvider && entry.prevModelId
            ? `${entry.prevProvider}/${entry.prevModelId}`
            : undefined;
        const text = prev
          ? isZh
            ? `已从 ${prev} 切换模型`
            : `Switched model from ${prev}`
          : isZh
            ? "已切换模型"
            : "Model switched";
        blocks.push({ kind: "notice", body: text });
        break;
      }
      case "background_notice": {
        const body = redactSecrets(entry.body.trim() || entry.rawText).trim();
        if (body.length > 0) blocks.push({ kind: "notice", body });
        break;
      }
      case "llm_error": {
        const detail = entry.errorMessage ? redactSecrets(entry.errorMessage) : "";
        blocks.push({
          kind: "notice",
          body: detail
            ? isZh
              ? `模型错误：${detail}`
              : `Model error: ${detail}`
            : isZh
              ? "模型请求失败"
              : "Model request failed",
        });
        break;
      }
      case "abort": {
        const reason = entry.reason ? redactSecrets(entry.reason) : "";
        blocks.push({
          kind: "notice",
          body: reason
            ? isZh
              ? `已中止：${reason}`
              : `Aborted: ${reason}`
            : isZh
              ? "已中止"
              : "Aborted",
        });
        break;
      }
      case "goal_finished": {
        blocks.push({
          kind: "notice",
          body: isZh
            ? `目标结束（${entry.outcome}，共 ${entry.rounds} 轮）`
            : `Goal finished (${entry.outcome}, ${entry.rounds} rounds)`,
        });
        break;
      }
      case "notice": {
        const body = redactSecrets(entry.text).trim();
        if (body.length > 0) blocks.push({ kind: "notice", body });
        break;
      }
      case "goal_round":
      case "hook":
      case "mcp_connect":
      case "reconnect":
      case "subagent":
      case "task_stats":
        break;
    }
  }

  return blocks;
}

function safeFence(content: string): string {
  let maxRun = 2;
  for (const match of content.matchAll(/`+/g)) {
    if (match[0].length > maxRun) maxRun = match[0].length;
  }
  return "`".repeat(maxRun + 1);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderMarkdown(input: TranscriptExportInput, blocks: readonly ExportBlock[]): string {
  const isZh = input.locale === "zh";
  const heading =
    sanitizeSingleLine(redactSecrets(input.title ?? "")) ||
    (isZh ? "PenguinHarness 对话记录" : "PenguinHarness Transcript");
  const lines: string[] = [`# ${heading}`, ""];

  const meta: string[] = [];
  if (input.sessionId) meta.push(`- Session: \`${sanitizeSingleLine(input.sessionId)}\``);
  meta.push(`- Agent: \`${sanitizeSingleLine(input.agentId)}\``);
  meta.push(`- ${isZh ? "模型" : "Model"}: \`${sanitizeSingleLine(input.modelLabel)}\``);
  meta.push(`- ${isZh ? "导出时间" : "Exported"}: ${input.exportedAt.toISOString()}`);
  lines.push(...meta, "", "---", "");

  for (const block of blocks) {
    switch (block.kind) {
      case "user":
        lines.push(`## ${block.heading ?? (isZh ? "用户" : "User")}`, "", block.body, "");
        break;
      case "assistant":
        lines.push(`## ${isZh ? "助手" : "Assistant"}`, "", block.body, "");
        break;
      case "thinking":
        lines.push(
          `<details>`,
          `<summary>${isZh ? "思考过程" : "Thinking"}</summary>`,
          "",
          block.body,
          "",
          `</details>`,
          "",
        );
        break;
      case "tool": {
        const title = block.heading ?? (isZh ? "工具" : "Tool");
        const status = block.status ? ` (${block.status})` : "";
        lines.push(`### ${isZh ? "工具" : "Tool"}: ${title}${status}`, "");
        if (block.output) {
          const fence = safeFence(block.output);
          lines.push(`${fence}text`, block.output, fence, "");
        }
        break;
      }
      case "notice":
        lines.push(
          block.body
            .split("\n")
            .map((line) => `> ${line}`)
            .join("\n"),
          "",
        );
        break;
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function renderHtml(input: TranscriptExportInput, blocks: readonly ExportBlock[]): string {
  const isZh = input.locale === "zh";
  const heading =
    sanitizeSingleLine(redactSecrets(input.title ?? "")) ||
    (isZh ? "PenguinHarness 对话记录" : "PenguinHarness Transcript");
  const lang = isZh ? "zh-CN" : "en";

  const metaRows: string[] = [];
  if (input.sessionId) {
    metaRows.push(
      `<span>Session: <code>${escapeHtml(sanitizeSingleLine(input.sessionId))}</code></span>`,
    );
  }
  metaRows.push(
    `<span>Agent: <code>${escapeHtml(sanitizeSingleLine(input.agentId))}</code></span>`,
  );
  metaRows.push(
    `<span>${isZh ? "模型" : "Model"}: <code>${escapeHtml(sanitizeSingleLine(input.modelLabel))}</code></span>`,
  );
  metaRows.push(
    `<span>${isZh ? "导出时间" : "Exported"}: ${escapeHtml(input.exportedAt.toISOString())}</span>`,
  );

  const sections = blocks.map((block) => {
    switch (block.kind) {
      case "user":
        return [
          `<section class="entry entry-user">`,
          `<h2>${escapeHtml(block.heading ?? (isZh ? "用户" : "User"))}</h2>`,
          `<div class="body">${escapeHtml(block.body)}</div>`,
          `</section>`,
        ].join("\n");
      case "assistant":
        return [
          `<section class="entry entry-assistant">`,
          `<h2>${isZh ? "助手" : "Assistant"}</h2>`,
          `<div class="body">${escapeHtml(block.body)}</div>`,
          `</section>`,
        ].join("\n");
      case "thinking":
        return [
          `<details class="entry entry-thinking">`,
          `<summary>${isZh ? "思考过程" : "Thinking"}</summary>`,
          `<div class="body">${escapeHtml(block.body)}</div>`,
          `</details>`,
        ].join("\n");
      case "tool": {
        const title = block.heading ?? (isZh ? "工具" : "Tool");
        const status = block.status ? ` (${block.status})` : "";
        const out = block.output ? `\n<pre><code>${escapeHtml(block.output)}</code></pre>` : "";
        return [
          `<section class="entry entry-tool">`,
          `<h3>${escapeHtml(`${isZh ? "工具" : "Tool"}: ${title}${status}`)}</h3>${out}`,
          `</section>`,
        ].join("\n");
      }
      case "notice":
        return `<aside class="entry entry-notice">${escapeHtml(block.body)}</aside>`;
    }
  });

  return [
    `<!doctype html>`,
    `<html lang="${lang}">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">`,
    `<title>${escapeHtml(heading)}</title>`,
    `<style>`,
    `:root { color-scheme: light dark; }`,
    `body { margin: 0 auto; max-width: 54rem; padding: 2rem 1.25rem; font: 15px/1.6 system-ui, -apple-system, sans-serif; }`,
    `header { border-bottom: 1px solid currentColor; padding-bottom: 1rem; margin-bottom: 1.5rem; }`,
    `h1 { font-size: 1.4rem; margin: 0 0 0.5rem; }`,
    `.meta { display: flex; flex-wrap: wrap; gap: 0.5rem 1.25rem; font-size: 0.875rem; opacity: 0.78; }`,
    `.entry { border-top: 1px solid rgba(128, 128, 128, 0.28); padding: 1rem 0; }`,
    `.entry:first-of-type { border-top: 0; }`,
    `h2, h3 { font-size: 0.95rem; margin: 0 0 0.5rem; }`,
    `.body { white-space: pre-wrap; word-break: break-word; }`,
    `pre { overflow-x: auto; padding: 0.75rem; border: 1px solid rgba(128, 128, 128, 0.28); font-size: 0.85rem; }`,
    `.entry-notice { font-size: 0.9rem; opacity: 0.8; }`,
    `</style>`,
    `</head>`,
    `<body>`,
    `<header>`,
    `<h1>${escapeHtml(heading)}</h1>`,
    `<div class="meta">${metaRows.join(" ")}</div>`,
    `</header>`,
    `<main>`,
    ...sections,
    `</main>`,
    `</body>`,
    `</html>`,
    ``,
  ].join("\n");
}

/** Renders visible transcript blocks to Markdown or standalone CSP-hardened HTML. */
export function renderTranscriptExport(format: ExportFormat, input: TranscriptExportInput): string {
  const blocks = collectVisibleExportBlocks(input.entries, {
    locale: input.locale,
    includeThinking: input.includeThinking,
  });
  return format === "html" ? renderHtml(input, blocks) : renderMarkdown(input, blocks);
}

function unwrapQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function formatFileTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
}

function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return (
    rel.length > 0 && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
  );
}

function isSameOrInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function hasForbiddenSegment(relPath: string): boolean {
  return relPath.split(path.sep).some((seg) => seg === ".git");
}

async function assertAncestorsInsideRoot(realRoot: string, targetPath: string): Promise<boolean> {
  let cursor = path.dirname(targetPath);
  while (true) {
    try {
      const realCursor = await fsp.realpath(cursor);
      return isSameOrInsideRoot(realRoot, realCursor);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") return false;
      const parent = path.dirname(cursor);
      if (parent === cursor) return false;
      cursor = parent;
    }
  }
}

export type ExportPathValidation =
  | {
      readonly ok: true;
      readonly filePath: string;
      readonly displayPath: string;
      readonly format: ExportFormat;
      readonly autoNamed: boolean;
    }
  | {
      readonly ok: false;
      readonly reason: "invalid_extension" | "unsafe_path" | "exists";
    };

/**
 * Validates and resolves an `/export [path]` destination strictly inside `baseDir`.
 * Allows only `.md` and `.html`, blocks traversal/external/symlink escapes, and refuses overwrite.
 */
export async function resolveSafeExportPath(
  rawArg: string,
  opts: { readonly baseDir: string; readonly sessionId?: string; readonly now?: Date },
): Promise<ExportPathValidation> {
  const realRoot = await fsp.realpath(opts.baseDir);
  const autoNamed = rawArg.trim().length === 0;
  const cleaned = unwrapQuotes(rawArg);

  let requested = cleaned;
  if (autoNamed) {
    const stamp = formatFileTimestamp(opts.now ?? new Date());
    const prefix = opts.sessionId
      ? `penguin-session-${shortSessionId(opts.sessionId)}`
      : "penguin-transcript";
    requested = `${prefix}-${stamp}.md`;
  } else {
    if (
      requested.length === 0 ||
      /[\u0000-\u001f\u007f]/.test(requested) ||
      requested.startsWith("~/") ||
      requested.startsWith("~\\")
    ) {
      return { ok: false, reason: "unsafe_path" };
    }
  }

  const resolved = path.resolve(realRoot, requested);
  if (!isInsideRoot(realRoot, resolved)) {
    return { ok: false, reason: "unsafe_path" };
  }
  const rel = path.relative(realRoot, resolved);
  if (hasForbiddenSegment(rel) || requested.endsWith("/") || requested.endsWith("\\")) {
    return { ok: false, reason: "unsafe_path" };
  }

  const ext = path.extname(resolved).toLowerCase();
  if (ext !== ".md" && ext !== ".html") {
    return { ok: false, reason: "invalid_extension" };
  }
  const format: ExportFormat = ext === ".html" ? "html" : "md";

  if (!(await assertAncestorsInsideRoot(realRoot, resolved))) {
    return { ok: false, reason: "unsafe_path" };
  }

  if (!autoNamed) {
    try {
      await fsp.lstat(resolved);
      return { ok: false, reason: "exists" };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        return { ok: false, reason: "unsafe_path" };
      }
    }
  }

  return {
    ok: true,
    filePath: resolved,
    displayPath: rel,
    format,
    autoNamed,
  };
}

export type ExportResult =
  | {
      readonly ok: true;
      readonly filePath: string;
      readonly displayPath: string;
      readonly format: ExportFormat;
    }
  | {
      readonly ok: false;
      readonly reason: "empty" | "invalid_extension" | "unsafe_path" | "exists" | "io_error";
      readonly detail?: string;
    };

async function writeExclusiveFile(filePath: string, content: string): Promise<void> {
  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | noFollow;
  const handle = await fsp.open(filePath, flags, 0o600);
  try {
    await handle.writeFile(content, "utf8");
  } finally {
    await handle.close();
  }
}

/**
 * Exports visible, secret-redacted transcript content to a safe local `.md` or `.html` file
 * inside `baseDir` without overwriting existing files or following symlinks.
 */
export async function exportTranscriptToFile(opts: {
  readonly rawArg: string;
  readonly baseDir: string;
  readonly input: TranscriptExportInput;
}): Promise<ExportResult> {
  const blocks = collectVisibleExportBlocks(opts.input.entries, {
    locale: opts.input.locale,
    includeThinking: opts.input.includeThinking,
  });
  if (blocks.length === 0) {
    return { ok: false, reason: "empty" };
  }

  try {
    const target = await resolveSafeExportPath(opts.rawArg, {
      baseDir: opts.baseDir,
      ...(opts.input.sessionId ? { sessionId: opts.input.sessionId } : {}),
      now: opts.input.exportedAt,
    });
    if (!target.ok) {
      return target;
    }

    const content =
      target.format === "html"
        ? renderHtml(opts.input, blocks)
        : renderMarkdown(opts.input, blocks);

    const realRoot = await fsp.realpath(opts.baseDir);
    await fsp.mkdir(path.dirname(target.filePath), { recursive: true });
    const realParent = await fsp.realpath(path.dirname(target.filePath));
    if (!isSameOrInsideRoot(realRoot, realParent)) {
      return { ok: false, reason: "unsafe_path" };
    }

    if (!target.autoNamed) {
      await writeExclusiveFile(target.filePath, content);
      return {
        ok: true,
        filePath: target.filePath,
        displayPath: target.displayPath,
        format: target.format,
      };
    }

    const ext = path.extname(target.filePath);
    const stem = target.filePath.slice(0, -ext.length);
    for (let suffix = 1; suffix <= MAX_AUTO_SUFFIX; suffix += 1) {
      const candidate = suffix === 1 ? target.filePath : `${stem}-${suffix}${ext}`;
      try {
        await writeExclusiveFile(candidate, content);
        return {
          ok: true,
          filePath: candidate,
          displayPath: path.relative(realRoot, candidate),
          format: target.format,
        };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "EEXIST") continue;
        throw err;
      }
    }
    return { ok: false, reason: "exists" };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") return { ok: false, reason: "exists" };
    if (code === "ELOOP") return { ok: false, reason: "unsafe_path" };
    return {
      ok: false,
      reason: "io_error",
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}
