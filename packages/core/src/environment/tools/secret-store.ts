/**
 * Secret-store filename guard shared across read-only workspace tools and missing-path hints.
 *
 * `.vault.toml` and `.project_config.toml` hold credentials and secrets that must never enter
 * conversation context. Because `read_file`, `list_files`, and `search_files` default to
 * `permission: "r"` (auto-approved under `read-only` approval mode), they enforce this guard
 * case-insensitively across every path segment, every parent and leaf `readlink` hop (stepping
 * `..` against the physically resolved parent directory rather than collapsing `..` lexically),
 * and canonical `realpath` inside the executing filesystem namespace.
 */
import path from "node:path";
import type { FsPort } from "./fs-port.js";

export interface SecretStoreFs {
  realpath(target: string): Promise<string>;
  readlink(target: string): Promise<string>;
}

export interface SecretStoreKit {
  isSecretBasename(name: string): boolean;
  secretStoreHit(fsPort: SecretStoreFs, resolvedPath: string): Promise<string | null>;
}

/**
 * Self-contained factory (captures zero outer module bindings so `fs-worker.ts` can embed it
 * verbatim inside the confined Node helper subprocess).
 */
export function createSecretStoreKit(
  pathMod: Pick<typeof path, "basename" | "dirname" | "isAbsolute" | "join" | "parse" | "resolve">,
): SecretStoreKit {
  const SECRET_NAMES = new Set([".vault.toml", ".project_config.toml"]);
  const MAX_SYMLINK_HOPS = 64;

  function lowerSecretName(name: string): string | null {
    const lower = name.toLowerCase();
    return SECRET_NAMES.has(lower) ? lower : null;
  }

  function isSecretBasename(name: string): boolean {
    return lowerSecretName(name) !== null;
  }

  function pathSegmentHit(rawPath: string): string | null {
    const parts = rawPath.split(/[\\/]+/);
    for (const part of parts) {
      if (part.length === 0) continue;
      const hit = lowerSecretName(part);
      if (hit !== null) return hit;
    }
    return null;
  }

  function splitRawSegments(rawPath: string): {
    isAbs: boolean;
    root: string;
    segments: string[];
  } {
    const parsed = pathMod.parse(rawPath);
    const isAbs = pathMod.isAbsolute(rawPath) || parsed.root.length > 0;
    const rest = isAbs ? rawPath.slice(parsed.root.length) : rawPath;
    const segments = rest.split(/[\\/]+/).filter((s) => s.length > 0 && s !== ".");
    return { isAbs, root: parsed.root || "/", segments };
  }

  async function secretStoreHit(
    fsPort: SecretStoreFs,
    resolvedPath: string,
  ): Promise<string | null> {
    const lexical = pathSegmentHit(resolvedPath);
    if (lexical !== null) return lexical;

    // Simulate kernel path resolution component-by-component without calling `path.resolve` on
    // link targets upfront: raw components (including `..`) stay in `queue` so any symlink before
    // `..` is physically resolved first and `..` steps from the physical target directory.
    const initial = splitRawSegments(resolvedPath);
    let cur = initial.isAbs
      ? initial.root
      : pathMod.parse(pathMod.resolve(resolvedPath)).root || "/";
    const queue = (
      initial.isAbs ? initial.segments : splitRawSegments(pathMod.resolve(resolvedPath)).segments
    ).slice();
    let hops = 0;

    while (queue.length > 0) {
      const seg = queue.shift()!;
      if (seg === "..") {
        cur = pathMod.dirname(cur);
        const parentHit = pathSegmentHit(cur);
        if (parentHit !== null) return parentHit;
        continue;
      }
      const segHit = lowerSecretName(seg);
      if (segHit !== null) return segHit;

      const candidate = pathMod.join(cur, seg);
      let linkTarget: string | null = null;
      try {
        linkTarget = await fsPort.readlink(candidate);
      } catch {
        linkTarget = null;
      }

      if (linkTarget === null) {
        cur = candidate;
        continue;
      }

      hops += 1;
      if (hops > MAX_SYMLINK_HOPS) break;

      const linkHit = pathSegmentHit(linkTarget);
      if (linkHit !== null) return linkHit;

      const parsedLink = splitRawSegments(linkTarget);
      if (parsedLink.isAbs) {
        cur = parsedLink.root;
      }
      queue.unshift(...parsedLink.segments);
    }

    try {
      const canonical = await fsPort.realpath(resolvedPath);
      const canonicalHit = pathSegmentHit(canonical);
      if (canonicalHit !== null) return canonicalHit;
    } catch {
      // Missing target, dangling symlink, or unreadable ancestor: segment & hop checks above ran.
    }
    return null;
  }

  return { isSecretBasename, secretStoreHit };
}

const defaultSecretStoreKit = createSecretStoreKit(path);

/** Whether `name` matches `.vault.toml` or `.project_config.toml` case-insensitively. */
export const isSecretStoreBasename: (name: string) => boolean =
  defaultSecretStoreKit.isSecretBasename;

/**
 * Returns the lowercased secret-store filename hit by `resolvedPath` (lexically, along any
 * parent or leaf symlink hop, or after canonical resolution through `fs`), or `null` when none.
 */
export function secretStoreHit(
  fs: Pick<FsPort, "realpath" | "readlink">,
  resolvedPath: string,
): Promise<string | null> {
  return defaultSecretStoreKit.secretStoreHit(fs, resolvedPath);
}
