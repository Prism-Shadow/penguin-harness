import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/amsp/records";

export const CODEMODE_EXECUTION_FILE = /^(cm_[a-f0-9]{16})\.jsonl$/;
export const CODEMODE_SESSION_DIR = /^([A-Za-z0-9_-]{1,128})\.codemode$/;
export const MAX_CODEMODE_SIDECAR_BYTES = 8 * 1024 * 1024;

export function codemodeTraceDirectory(traceDateDir: string, sessionId: string): string {
  const folder = `${sessionId}.codemode`;
  if (!CODEMODE_SESSION_DIR.test(folder)) throw new Error("Invalid CodeMode session id");
  return path.join(traceDateDir, folder);
}

export function codemodeExecutionIds(records: readonly AmspRecord[]): string[] {
  return [
    ...new Set(
      records.flatMap((record) => {
        const payload = record?.payload;
        return payload &&
          typeof payload === "object" &&
          "type" in payload &&
          payload.type === "codemode_begin" &&
          typeof payload.execution_id === "string" &&
          CODEMODE_EXECUTION_FILE.test(`${payload.execution_id}.jsonl`)
          ? [payload.execution_id]
          : [];
      }),
    ),
  ];
}

export async function readCodemodeSidecar(
  dateDir: string,
  sessionId: string,
  executionId: string,
): Promise<string | undefined> {
  const name = `${executionId}.jsonl`;
  if (!CODEMODE_EXECUTION_FILE.test(name)) return;
  const directory = codemodeTraceDirectory(dateDir, sessionId);
  const file = path.join(directory, name);
  try {
    if (!(await lstat(directory)).isDirectory()) return;
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > MAX_CODEMODE_SIDECAR_BYTES) return;
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
