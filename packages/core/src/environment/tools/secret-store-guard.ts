/**
 * Shared secret-store path guard for the built-in file tools (`read_file`, `write_file`,
 * `edit_file`).
 *
 * The default system prompt places `.vault.toml` and `.project_config.toml` off-limits
 * because they hold provider credentials, agent vault secrets, and `[command_policy]`.
 * Every file tool enforces that boundary itself through the Session's {@link FsPort}
 * (never calling host `node:fs` directly), so confined sandboxes (such as the WSL helper
 * with remapped paths) resolve symlinks in the same filesystem view the tool operates on.
 */
import path from "node:path";
import type { FsPort } from "./fs-port.js";

/** Secret-store basenames refused regardless of directory. */
const SECRET_BASENAMES = new Set([".vault.toml", ".project_config.toml"]);

/** Symlink hops followed before stopping (mirrors `fs-port.ts` / `atomic-write.ts`). */
const MAX_SYMLINK_HOPS = 40;

/**
 * Normalizes a path's final segment for secret-store matching:
 * - Extracts the basename across both POSIX `/` and Windows `\` (and strips any Windows
 *   drive prefix via `path.win32.basename`).
 * - Strips NTFS Alternate Data Stream suffixes (`name:stream`, `name::$DATA`).
 * - Strips trailing ASCII dots and spaces that Win32/NTFS silently trims (`.vault.toml.`).
 * - Lowercases so case-insensitive filesystems (macOS/Windows) cannot bypass via `.VAULT.TOML`.
 */
function normalizeSecretBasename(candidate: string): string {
  const base = path.win32.basename(candidate);
  const colonIndex = base.indexOf(":");
  const withoutAds = colonIndex === -1 ? base : base.slice(0, colonIndex);
  return withoutAds.replace(/[. ]+$/, "").toLowerCase();
}

function basenameSecretHit(candidate: string): string | null {
  const normalized = normalizeSecretBasename(candidate);
  return SECRET_BASENAMES.has(normalized) ? normalized : null;
}

/**
 * Returns the secret-store name (`".vault.toml"` or `".project_config.toml"`) that
 * `resolved` hits, or `null` if it is clear.
 *
 * Checks:
 * 1. The lexical path itself (catches direct access, case variants, Windows trailing
 *    dot/space, and NTFS ADS spellings even when the file does not exist).
 * 2. Every hop along the symlink chain via `fs.readlink` (catches single-hop, multi-hop
 *    including intermediate `.vault.toml` hops, and dangling symlinks).
 * 3. The canonical `fs.realpath(resolved)` (catches any final target resolved by the
 *    injected `FsPort`, including sandboxed/remapped views).
 */
export async function secretStoreHit(resolved: string, fs: FsPort): Promise<string | null> {
  const directHit = basenameSecretHit(resolved);
  if (directHit !== null) return directHit;

  let current = resolved;
  const visited = new Set<string>([current]);
  for (let hop = 0; hop < MAX_SYMLINK_HOPS; hop += 1) {
    let link: string;
    try {
      link = await fs.readlink(current);
    } catch {
      break;
    }
    const linkHit = basenameSecretHit(link);
    if (linkHit !== null) return linkHit;

    let baseDir = path.dirname(current);
    if (!path.isAbsolute(link)) {
      try {
        baseDir = await fs.realpath(baseDir);
      } catch {
        // Parent may not exist yet or be unreadable: fall back to the lexical parent.
      }
    }
    const next = path.resolve(baseDir, link);
    const nextHit = basenameSecretHit(next);
    if (nextHit !== null) return nextHit;

    if (visited.has(next)) break;
    visited.add(next);
    current = next;
  }

  try {
    const real = await fs.realpath(resolved);
    const realHit = basenameSecretHit(real);
    if (realHit !== null) return realHit;
  } catch {
    // Missing file, dangling link, link cycle, or permission error: lexical name and
    // every readlink hop were already checked above.
  }

  return null;
}

/** Refusal message emitted when a file tool blocks access to a secret store. */
export function secretStoreRefusalMessage(
  action: "read" | "write" | "edit",
  filePath: string,
  secretHit: string,
): string {
  if (action === "read") {
    return `Refusing to read "${filePath}": ${secretHit} holds the user's secrets and must never enter the conversation.`;
  }
  return `Refusing to ${action} "${filePath}": ${secretHit} holds the user's secrets and configuration and must not be modified or exposed.`;
}
