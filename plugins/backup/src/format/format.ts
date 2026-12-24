/**
 * The backup file: one gzip stream over a POSIX tar, holding one part, several or all four. Its
 * entries come in a fixed order, which is also the order a restore replays them in:
 *
 *   backup.json                                              the manifest, first
 *   projects/<projectId>/project.json                        then the Project's config.toml
 *   projects/<projectId>/config.toml
 *   plugins/plugins.json
 *   agent-state/<projectId>/<agentId>.json                   then the Agent's package
 *   agent-state/<projectId>/<agentId>.zip
 *   traces/<projectId>/<agentId>/<sessionId>/<date>/<index>.jsonl
 *   summary.json                                             last: a file without it is incomplete
 *
 * Names are ids only, so a file written on one system reads the same on another. Integrity is
 * gzip's own (its CRC-32 and length, which the decompressor checks) plus `summary.json` last: a
 * reader goes through the whole file before anything is restored.
 *
 * `format` is the version of this layout, not of the app: a reader refuses a newer one.
 */
import type { BackupManifest, BackupPart } from "../types.js";
import { BACKUP_PARTS } from "../types.js";

/** The newest backup file format this build reads and writes. */
export const BACKUP_FORMAT = 1;

export const MANIFEST_ENTRY = "backup.json";
export const SUMMARY_ENTRY = "summary.json";
export const PLUGINS_ENTRY = "plugins/plugins.json";

/** Why a file cannot be restored, as the page and the CLI word it. */
export type BackupFormatProblem = "not_a_backup" | "damaged" | "format_too_new" | "part_missing";

export class BackupFormatError extends Error {
  override readonly name = "BackupFormatError";
  constructor(
    readonly problem: BackupFormatProblem,
    message: string,
  ) {
    super(message);
  }
}

/** What an entry name says, or null for a name this format does not know (ignored). */
export type BackupEntry =
  | { kind: "manifest" }
  | { kind: "summary" }
  | { kind: "project"; projectId: string }
  | { kind: "projectConfig"; projectId: string }
  | { kind: "plugins" }
  | { kind: "agent"; projectId: string; agentId: string }
  | { kind: "agentPackage"; projectId: string; agentId: string }
  | {
      kind: "trace";
      projectId: string;
      agentId: string;
      sessionId: string;
      date: string;
      index: number;
    };

const ID = "([A-Za-z0-9_-]{1,128})";
const PROJECT = new RegExp(`^projects/${ID}/(project\\.json|config\\.toml)$`);
const AGENT = new RegExp(`^agent-state/${ID}/${ID}\\.(json|zip)$`);
const TRACE = new RegExp(`^traces/${ID}/${ID}/${ID}/(\\d{4}-\\d{2}-\\d{2})/(\\d{1,6})\\.jsonl$`);

/** Entry names, as the writer writes them. */
export const entryName = {
  project: (projectId: string) => `projects/${projectId}/project.json`,
  projectConfig: (projectId: string) => `projects/${projectId}/config.toml`,
  agent: (projectId: string, agentId: string) => `agent-state/${projectId}/${agentId}.json`,
  agentPackage: (projectId: string, agentId: string) => `agent-state/${projectId}/${agentId}.zip`,
  trace: (projectId: string, agentId: string, sessionId: string, date: string, index: number) =>
    `traces/${projectId}/${agentId}/${sessionId}/${date}/${index}.jsonl`,
};

export function parseEntryName(name: string): BackupEntry | null {
  if (name === MANIFEST_ENTRY) return { kind: "manifest" };
  if (name === SUMMARY_ENTRY) return { kind: "summary" };
  if (name === PLUGINS_ENTRY) return { kind: "plugins" };
  const project = PROJECT.exec(name);
  if (project !== null) {
    return project[2] === "project.json"
      ? { kind: "project", projectId: project[1]! }
      : { kind: "projectConfig", projectId: project[1]! };
  }
  const agent = AGENT.exec(name);
  if (agent !== null) {
    const ids = { projectId: agent[1]!, agentId: agent[2]! };
    return agent[3] === "json" ? { kind: "agent", ...ids } : { kind: "agentPackage", ...ids };
  }
  const trace = TRACE.exec(name);
  if (trace !== null) {
    const index = Number(trace[5]);
    if (index < 1) return null;
    return {
      kind: "trace",
      projectId: trace[1]!,
      agentId: trace[2]!,
      sessionId: trace[3]!,
      date: trace[4]!,
      index,
    };
  }
  return null;
}

/** The part an entry belongs to; null for the manifest and the summary. */
export function partOf(entry: BackupEntry): BackupPart | null {
  switch (entry.kind) {
    case "project":
    case "projectConfig":
      return "projects";
    case "plugins":
      return "plugins";
    case "agent":
    case "agentPackage":
      return "agent-state";
    case "trace":
      return "traces";
    default:
      return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** The manifest in `text`, checked for what a reader relies on. */
export function parseManifest(text: string): BackupManifest {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new BackupFormatError("not_a_backup", "backup.json is not JSON.");
  }
  if (!isRecord(doc)) throw new BackupFormatError("not_a_backup", "backup.json is not an object.");
  const { format, parts, createdAt, app, source } = doc;
  if (typeof format !== "number" || !Number.isInteger(format) || format < 1) {
    throw new BackupFormatError("not_a_backup", "backup.json names no format.");
  }
  if (format > BACKUP_FORMAT) {
    throw new BackupFormatError(
      "format_too_new",
      `This backup was made by a newer version (format ${format}); update this install first.`,
    );
  }
  if (
    !Array.isArray(parts) ||
    !parts.every((p) => BACKUP_PARTS.includes(p as BackupPart)) ||
    typeof createdAt !== "string" ||
    !isRecord(app) ||
    typeof app.version !== "string"
  ) {
    throw new BackupFormatError("not_a_backup", "backup.json does not say what it holds.");
  }
  const src = isRecord(source) ? source : {};
  return {
    format,
    parts: BACKUP_PARTS.filter((p) => parts.includes(p)),
    createdAt,
    app: { version: app.version },
    source: {
      os: typeof src.os === "string" ? src.os : "",
      arch: typeof src.arch === "string" ? src.arch : "",
    },
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * A backup's file name, begun at `at` (local time): `PenguinHarness-projects-2026-12-15-0930.tar.gz`,
 * or `PenguinHarness-backup-…` for more parts than one. `choice` is a name of `choiceName`.
 */
export function backupFileName(choice: string, at: Date): string {
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const what = (BACKUP_PARTS as readonly string[]).includes(choice) ? choice : "backup";
  return `PenguinHarness-${what}-${day}-${pad(at.getHours())}${pad(at.getMinutes())}.tar.gz`;
}

/** Whether version `a` is newer than `b` (dotted numbers; a pre-release tail is ignored). */
export function isNewerVersion(a: string, b: string): boolean {
  const nums = (v: string) =>
    v
      .split(/[-+]/)[0]!
      .split(".")
      .map((n) => Number(n) || 0);
  const [x, y] = [nums(a), nums(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}
