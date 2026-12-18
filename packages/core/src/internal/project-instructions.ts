import fs from "node:fs/promises";
import path from "node:path";
import { modelVisiblePath } from "./model-visible-path.js";
import { projectDirectories } from "./project-directories.js";

const FILENAMES = ["AGENTS.override.md", "AGENTS.md", "CLAUDE.md"] as const;
const MAX_BYTES = 32 * 1024;

/** Loads up to 32 KiB of project instructions across {@link projectDirectories}. */
export async function loadProjectInstructions(cwd: string): Promise<string> {
  const chunks: string[] = [];
  let remaining = MAX_BYTES;

  for (const dir of await projectDirectories(cwd)) {
    for (const name of FILENAMES) {
      const filePath = path.join(dir, name);
      try {
        const stat = await fs.stat(filePath);
        if (!stat.isFile() || stat.size === 0) continue;

        const header = chunks.length === 0 ? "# Project instructions\n\n" : "\n\n";
        const prefix = `${header}Instructions from ${modelVisiblePath(filePath)}:\n`;
        const prefixBytes = Buffer.byteLength(prefix, "utf8");
        const budget = remaining - prefixBytes;
        if (budget <= 0) return chunks.join("");

        const buffer = Buffer.allocUnsafe(Math.min(stat.size, budget));
        let bytesRead = 0;
        const handle = await fs.open(filePath, "r");
        try {
          while (bytesRead < buffer.length) {
            const r = await handle.read(buffer, bytesRead, buffer.length - bytesRead, bytesRead);
            if (r.bytesRead === 0) break;
            bytesRead += r.bytesRead;
          }
        } finally {
          await handle.close();
        }

        const truncated = stat.size > budget;
        const decoder = new TextDecoder("utf-8", { fatal: true });
        const text = decoder.decode(buffer.subarray(0, bytesRead), { stream: true }).trimEnd();
        if (!text) {
          if (truncated) return chunks.join("");
          continue;
        }

        chunks.push(`${prefix}${text}`);
        remaining -= prefixBytes + Buffer.byteLength(text, "utf8");
        if (truncated || remaining <= 0) return chunks.join("");
        break;
      } catch {
        continue;
      }
    }
  }

  return chunks.join("");
}
