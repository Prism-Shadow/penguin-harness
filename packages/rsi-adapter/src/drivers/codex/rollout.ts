/**
 * Codex CLI rollout discovery and byte-cursor incremental reader. Discovers
 * `<codexHome>/sessions/YYYY/MM/DD/*.jsonl` (and optional extra roots), indexes strictly by
 * `session_meta` ID, detects rotation/truncation via file identity + size, only advances cursor on
 * complete newline-terminated lines, and tracks torn tails and corrupt lines.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open, readdir, stat as fsStat } from "node:fs/promises";
import path from "node:path";
import { createZstdDecompress } from "node:zlib";
import type { AmspRecord } from "@prismshadow/amsp/records";

export interface RolloutRawEntry {
  timestamp: string;
  type: string;
  payload: Record<string, unknown>;
}

export interface DiscoveredRollout {
  sessionId: string;
  filePath: string;
  homeRef: string;
  workspace: string | null;
  startedAt: string;
  updatedAt: string;
  cliVersion: string | null;
  sizeBytes: number;
  fileIdentity: string;
}

export interface RolloutReadResult {
  fileIdentity: string;
  byteOffset: number;
  headPrefixSha256: string | null;
  reset: boolean;
  tornTail: boolean;
  droppedLines: number;
  entries: RolloutRawEntry[];
}

export interface RolloutCursor {
  byteOffset: number;
  fileIdentity: string | null;
  headPrefixSha256?: string | null;
}

const HEAD_CHUNK_BYTES = 64 * 1024;
const MAX_HEAD_LINE_BYTES = 1024 * 1024;
const READ_CHUNK_BYTES = 1024 * 1024;
const HEAD_FINGERPRINT_BYTES = 4096;
export const DEFAULT_MAX_ZST_DECOMPRESSED_BYTES = 128 * 1024 * 1024;

function statIdentity(stat: { dev: number | bigint; ino: number | bigint }): string {
  return `${String(stat.dev)}:${String(stat.ino)}`;
}

/** The identity and size a repeat pull compares against the stored cursor, without reading bytes. */
export async function rolloutFileState(
  filePath: string,
): Promise<{ identity: string; size: number } | null> {
  try {
    const info = await fsStat(filePath, { bigint: true });
    return { identity: statIdentity(info), size: Number(info.size) };
  } catch {
    return null;
  }
}

function canonicalPathKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function normalizeWorkspacePath(workspace: string): string {
  const resolved = path.resolve(workspace);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

async function computeHeadFingerprint(
  handle: Awaited<ReturnType<typeof open>>,
  prefixLen: number,
): Promise<string | null> {
  if (prefixLen <= 0) return null;
  const len = Math.min(prefixLen, HEAD_FINGERPRINT_BYTES);
  const buf = Buffer.allocUnsafe(len);
  let offset = 0;
  while (offset < len) {
    const { bytesRead } = await handle.read(buf, offset, len - offset, offset);
    if (bytesRead === 0) break;
    offset += bytesRead;
  }
  return offset === 0 ? null : sha256Hex(buf.subarray(0, offset));
}

async function readHeadLine(filePath: string): Promise<{
  firstLine: string | null;
  sizeBytes: number;
  mtimeMs: number;
  mtimeIso: string;
  fileIdentity: string;
}> {
  if (filePath.endsWith(".jsonl.zst")) {
    const fileStat = await fsStat(filePath, { bigint: true });
    let firstLine: string | null = null;
    await streamZstText(filePath, {
      maxDecompressedBytes: MAX_HEAD_LINE_BYTES,
      stopAfterFirstLine: true,
      onCompleteText: (text) => {
        const line = text.replace(/\r$/, "").trim();
        if (line !== "") firstLine = line;
      },
    });
    const mtimeMs = Number(fileStat.mtimeMs);
    return {
      firstLine,
      sizeBytes: Number(fileStat.size),
      mtimeMs,
      mtimeIso: new Date(mtimeMs).toISOString(),
      fileIdentity: statIdentity(fileStat),
    };
  }
  const handle = await open(filePath, "r");
  try {
    const stat = await handle.stat({ bigint: true });
    const len = Number(stat.size);
    const cap = Math.min(len, MAX_HEAD_LINE_BYTES);
    let firstLine: string | null = null;
    if (cap > 0) {
      const chunks: Buffer[] = [];
      let total = 0;
      const chunk = Buffer.allocUnsafe(HEAD_CHUNK_BYTES);
      while (total < cap) {
        const toRead = Math.min(HEAD_CHUNK_BYTES, cap - total);
        const { bytesRead } = await handle.read(chunk, 0, toRead, total);
        if (bytesRead === 0) break;
        const slice = chunk.subarray(0, bytesRead);
        const nl = slice.indexOf(0x0a);
        if (nl !== -1) {
          chunks.push(Buffer.from(slice.subarray(0, nl)));
          firstLine = Buffer.concat(chunks).toString("utf8").replace(/\r$/, "").trim();
          break;
        }
        chunks.push(Buffer.from(slice));
        total += bytesRead;
      }
      if (firstLine === null && total === len && chunks.length > 0) {
        const text = Buffer.concat(chunks).toString("utf8").replace(/\r$/, "").trim();
        if (text !== "") firstLine = text;
      }
    }
    const mtimeMs = Number(stat.mtimeMs);
    return {
      firstLine,
      sizeBytes: len,
      mtimeMs,
      mtimeIso: new Date(mtimeMs).toISOString(),
      fileIdentity: statIdentity(stat),
    };
  } finally {
    await handle.close();
  }
}

async function streamZstText(
  filePath: string,
  opts: {
    maxDecompressedBytes: number;
    stopAfterFirstLine?: boolean;
    onCompleteText: (text: string) => void;
  },
): Promise<{ tornTail: boolean }> {
  return new Promise((resolve, reject) => {
    const src = createReadStream(filePath);
    const zst = createZstdDecompress();
    let carry: Buffer = Buffer.alloc(0);
    let decompressedBytes = 0;
    let finishedEarly = false;
    let settled = false;

    const fail = (err: unknown): void => {
      if (settled) return;
      settled = true;
      src.destroy();
      zst.destroy();
      reject(err);
    };

    src.on("error", fail);
    zst.on("error", fail);
    zst.on("data", (chunk: Buffer) => {
      if (settled || finishedEarly) return;
      decompressedBytes += chunk.length;
      if (decompressedBytes > opts.maxDecompressedBytes) {
        fail(
          new Error(
            `Zstd rollout ${path.basename(filePath)} exceeds maxDecompressedBytes (${opts.maxDecompressedBytes}).`,
          ),
        );
        return;
      }
      const combined = carry.length > 0 ? Buffer.concat([carry, chunk]) : chunk;
      if (opts.stopAfterFirstLine) {
        const nl = combined.indexOf(0x0a);
        if (nl !== -1) {
          opts.onCompleteText(combined.subarray(0, nl).toString("utf8"));
          finishedEarly = true;
          carry = Buffer.alloc(0);
          src.destroy();
          zst.destroy();
          if (!settled) {
            settled = true;
            resolve({ tornTail: false });
          }
          return;
        }
        carry = Buffer.from(combined);
        return;
      }

      const lastNl = combined.lastIndexOf(0x0a);
      if (lastNl === -1) {
        carry = Buffer.from(combined);
        return;
      }
      opts.onCompleteText(combined.subarray(0, lastNl + 1).toString("utf8"));
      carry = Buffer.from(combined.subarray(lastNl + 1));
    });

    zst.on("end", () => {
      if (settled) return;
      settled = true;
      if (opts.stopAfterFirstLine && carry.length > 0) {
        opts.onCompleteText(carry.toString("utf8"));
        resolve({ tornTail: false });
        return;
      }
      resolve({ tornTail: carry.length > 0 });
    });

    src.pipe(zst);
  });
}

function parseSessionMetaHeader(line: string | null): {
  sessionId: string;
  workspace: string | null;
  startedAt: string;
  cliVersion: string | null;
} | null {
  if (line === null || line === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.type !== "session_meta") return null;
  const payload =
    typeof obj.payload === "object" && obj.payload !== null && !Array.isArray(obj.payload)
      ? (obj.payload as Record<string, unknown>)
      : obj;
  const sessionId =
    typeof payload.id === "string" && payload.id !== ""
      ? payload.id
      : typeof payload.session_id === "string" && payload.session_id !== ""
        ? payload.session_id
        : null;
  if (sessionId === null) return null;
  const workspace =
    typeof payload.cwd === "string" && payload.cwd !== ""
      ? payload.cwd
      : typeof payload.workspace === "string" && payload.workspace !== ""
        ? payload.workspace
        : null;
  const startedAt =
    typeof payload.timestamp === "string" && payload.timestamp !== ""
      ? payload.timestamp
      : typeof obj.timestamp === "string" && obj.timestamp !== ""
        ? obj.timestamp
        : new Date(0).toISOString();
  const cliVersion =
    typeof payload.cli_version === "string" && payload.cli_version !== ""
      ? payload.cli_version
      : null;
  return { sessionId, workspace, startedAt, cliVersion };
}

async function collectJsonlFiles(dir: string, out: string[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const abs = path.join(dir, entry.name);
    const stat = await lstat(abs).catch(() => null);
    if (stat === null || stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      await collectJsonlFiles(abs, out);
    } else if (
      stat.isFile() &&
      (entry.name.endsWith(".jsonl") || entry.name.endsWith(".jsonl.zst"))
    ) {
      out.push(abs);
    }
  }
}

export async function discoverRolloutFiles(
  codexHome: string,
  extraRoots: readonly string[] = [],
): Promise<DiscoveredRollout[]> {
  const resolvedHome = path.resolve(codexHome);
  const roots = [path.join(resolvedHome, "sessions"), ...extraRoots.map((r) => path.resolve(r))];
  const rawFiles: string[] = [];
  for (const root of roots) {
    await collectJsonlFiles(root, rawFiles);
  }

  const seenPaths = new Set<string>();
  const bySession = new Map<string, DiscoveredRollout>();
  for (const filePath of rawFiles) {
    const key = canonicalPathKey(filePath);
    if (seenPaths.has(key)) continue;
    seenPaths.add(key);

    const head = await readHeadLine(filePath).catch(() => null);
    if (head === null) continue;
    const meta = parseSessionMetaHeader(head.firstLine);
    if (meta === null) continue;
    const startedMs = Date.parse(meta.startedAt);
    const updatedAt =
      Number.isFinite(startedMs) && head.mtimeMs <= startedMs ? meta.startedAt : head.mtimeIso;
    const nextItem: DiscoveredRollout = {
      sessionId: meta.sessionId,
      filePath,
      homeRef: resolvedHome,
      workspace: meta.workspace,
      startedAt: meta.startedAt,
      updatedAt,
      cliVersion: meta.cliVersion,
      sizeBytes: head.sizeBytes,
      fileIdentity: head.fileIdentity,
    };
    const prev = bySession.get(meta.sessionId);
    if (
      prev === undefined ||
      Date.parse(nextItem.updatedAt) > Date.parse(prev.updatedAt) ||
      (Date.parse(nextItem.updatedAt) === Date.parse(prev.updatedAt) &&
        nextItem.sizeBytes > prev.sizeBytes)
    ) {
      bySession.set(meta.sessionId, nextItem);
    }
  }
  return [...bySession.values()];
}

export function listDiscoveredRollouts(
  rollouts: readonly DiscoveredRollout[],
  opts: { workspace?: string; page?: number; pageSize?: number } = {},
): { items: DiscoveredRollout[]; hasMore: boolean } {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.max(1, Math.min(200, opts.pageSize ?? 50));
  const targetWorkspace =
    opts.workspace === undefined ? undefined : normalizeWorkspacePath(opts.workspace);
  const filtered = rollouts
    .filter(
      (item) =>
        targetWorkspace === undefined ||
        (item.workspace !== null && normalizeWorkspacePath(item.workspace) === targetWorkspace),
    )
    .sort((a, b) => {
      const aMs = Date.parse(a.updatedAt);
      const bMs = Date.parse(b.updatedAt);
      if (aMs !== bMs) return aMs > bMs ? -1 : 1;
      return a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0;
    });
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);
  return { items, hasMore: start + items.length < filtered.length };
}

function parseRolloutLines(completeText: string, entries: RolloutRawEntry[]): number {
  let droppedLines = 0;
  for (const rawLine of completeText.split("\n")) {
    const line = rawLine.replace(/\r$/, "").trim();
    if (line === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      droppedLines += 1;
      continue;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      droppedLines += 1;
      continue;
    }
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.type !== "string" || obj.type === "") {
      droppedLines += 1;
      continue;
    }
    const ts =
      typeof obj.timestamp === "string" && obj.timestamp !== ""
        ? obj.timestamp
        : new Date(0).toISOString();
    const payload =
      typeof obj.payload === "object" && obj.payload !== null && !Array.isArray(obj.payload)
        ? (obj.payload as Record<string, unknown>)
        : obj;
    entries.push({ timestamp: ts, type: obj.type, payload });
  }
  return droppedLines;
}

export async function readRolloutIncremental(
  filePath: string,
  cursor?: RolloutCursor,
  opts: { maxDecompressedBytes?: number } = {},
): Promise<RolloutReadResult> {
  if (filePath.endsWith(".jsonl.zst")) {
    const handle = await open(filePath, "r");
    let size: number;
    let fileIdentity: string;
    let headPrefixSha256: string | null;
    try {
      const stat = await handle.stat({ bigint: true });
      size = Number(stat.size);
      fileIdentity = statIdentity(stat);
      headPrefixSha256 = size > 0 ? await computeHeadFingerprint(handle, size) : null;
    } finally {
      await handle.close();
    }
    const unchangedZst =
      cursor !== undefined &&
      cursor.byteOffset === size &&
      (cursor.fileIdentity === null || cursor.fileIdentity === fileIdentity) &&
      (cursor.headPrefixSha256 === undefined ||
        cursor.headPrefixSha256 === null ||
        cursor.headPrefixSha256 === headPrefixSha256);
    if (unchangedZst) {
      return {
        fileIdentity,
        byteOffset: size,
        headPrefixSha256,
        reset: false,
        tornTail: false,
        droppedLines: 0,
        entries: [],
      };
    }
    const entries: RolloutRawEntry[] = [];
    let droppedLines = 0;
    const { tornTail } = await streamZstText(filePath, {
      maxDecompressedBytes: opts.maxDecompressedBytes ?? DEFAULT_MAX_ZST_DECOMPRESSED_BYTES,
      onCompleteText: (text) => {
        droppedLines += parseRolloutLines(text, entries);
      },
    });
    return {
      fileIdentity,
      byteOffset: size,
      headPrefixSha256,
      reset: cursor !== undefined,
      tornTail,
      droppedLines,
      entries,
    };
  }

  const handle = await open(filePath, "r");
  try {
    const stat = await handle.stat({ bigint: true });
    const size = Number(stat.size);
    const fileIdentity = statIdentity(stat);
    let reset =
      cursor !== undefined &&
      ((cursor.fileIdentity !== null && cursor.fileIdentity !== fileIdentity) ||
        size < cursor.byteOffset);
    if (
      !reset &&
      cursor !== undefined &&
      cursor.byteOffset > 0 &&
      cursor.headPrefixSha256 !== undefined &&
      cursor.headPrefixSha256 !== null
    ) {
      const currentHeadHash = await computeHeadFingerprint(handle, cursor.byteOffset);
      if (currentHeadHash !== cursor.headPrefixSha256) {
        reset = true;
      }
    }
    const startOffset = reset || cursor === undefined ? 0 : cursor.byteOffset;
    const toRead = Math.max(0, size - startOffset);
    if (toRead === 0) {
      const headPrefixSha256 =
        startOffset > 0 ? await computeHeadFingerprint(handle, startOffset) : null;
      return {
        fileIdentity,
        byteOffset: startOffset,
        headPrefixSha256,
        reset,
        tornTail: false,
        droppedLines: 0,
        entries: [],
      };
    }

    const entries: RolloutRawEntry[] = [];
    let droppedLines = 0;
    let carry: Buffer = Buffer.alloc(0);
    let readPos = startOffset;
    let nextOffset = startOffset;
    const chunkBuf = Buffer.allocUnsafe(Math.min(READ_CHUNK_BYTES, toRead));

    while (readPos < size) {
      const want = Math.min(chunkBuf.length, size - readPos);
      const { bytesRead } = await handle.read(chunkBuf, 0, want, readPos);
      if (bytesRead === 0) break;
      readPos += bytesRead;

      const combined =
        carry.length > 0
          ? Buffer.concat([carry, chunkBuf.subarray(0, bytesRead)])
          : chunkBuf.subarray(0, bytesRead);
      const lastNewline = combined.lastIndexOf(0x0a);
      if (lastNewline === -1) {
        carry = Buffer.from(combined);
        continue;
      }

      const completeText = combined.subarray(0, lastNewline + 1).toString("utf8");
      nextOffset += lastNewline + 1;
      carry = Buffer.from(combined.subarray(lastNewline + 1));
      droppedLines += parseRolloutLines(completeText, entries);
    }

    const headPrefixSha256 =
      nextOffset > 0 ? await computeHeadFingerprint(handle, nextOffset) : null;
    return {
      fileIdentity,
      byteOffset: nextOffset,
      headPrefixSha256,
      reset,
      tornTail: carry.length > 0,
      droppedLines,
      entries,
    };
  } finally {
    await handle.close();
  }
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** Lightweight M2-PR1 conversion of raw rollout entries to AMSP records (full 19-type normalizer lands in M2-PR2). */
export function rolloutEntriesToAmsp(
  entries: readonly RolloutRawEntry[],
  fallbackMeta: { sessionId: string; provider?: string; modelId?: string },
): AmspRecord[] {
  const records: AmspRecord[] = [];
  for (const entry of entries) {
    if (entry.type === "session_meta") {
      records.push({
        timestamp: entry.timestamp,
        type: "session_meta",
        payload: {
          session_id:
            nonEmptyString(entry.payload.id) ??
            nonEmptyString(entry.payload.session_id) ??
            fallbackMeta.sessionId,
          provider:
            nonEmptyString(entry.payload.model_provider) ?? fallbackMeta.provider ?? "openai",
          model_id: nonEmptyString(entry.payload.model) ?? fallbackMeta.modelId ?? "codex",
        },
      } as unknown as AmspRecord);
      continue;
    }
    if (entry.type === "event_msg") {
      const evType = entry.payload.type;
      if (evType === "user_message" && typeof entry.payload.message === "string") {
        records.push({
          timestamp: entry.timestamp,
          type: "model_msg",
          payload: { type: "text", role: "user", text: entry.payload.message },
        } as unknown as AmspRecord);
      } else if (evType === "agent_message" && typeof entry.payload.message === "string") {
        records.push({
          timestamp: entry.timestamp,
          type: "model_msg",
          payload: { type: "text", role: "assistant", text: entry.payload.message },
        } as unknown as AmspRecord);
      } else if (evType === "task_started") {
        records.push({
          timestamp: entry.timestamp,
          type: "event_msg",
          payload: { type: "task_begin" },
        } as unknown as AmspRecord);
      } else if (evType === "task_complete") {
        records.push({
          timestamp: entry.timestamp,
          type: "event_msg",
          payload: { type: "task_end" },
        } as unknown as AmspRecord);
      }
    }
  }
  return records;
}
