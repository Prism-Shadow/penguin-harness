/**
 * Validation and decoding of a `SkillBundle` off the wire (PRFC-0028). Everything a hostile or
 * careless sender could get wrong is checked before a single byte is written anywhere: the
 * layout, the paths (they become file names on the target's disk), the sizes, and that the
 * claimed digest is the digest of the decoded bytes. What passes comes back decoded, ready to
 * write byte for byte.
 */
import { computeSkillBundleSha256 } from "./hash.js";
import type { SkillBundleRawFile } from "./types.js";

export const SKILL_LIMITS = {
  /** Decoded bytes over every file. */
  maxTotalBytes: 14 * 1024 * 1024,
  maxFiles: 200,
  maxFileBytes: 5 * 1024 * 1024,
} as const;

/** `skill_too_large` is `413`; `skill_invalid_format` is `422`. */
export type SkillBundleIssueKind = "skill_too_large" | "skill_invalid_format";

export type SkillBundleResult =
  | {
      ok: true;
      name: string;
      files: SkillBundleRawFile[];
      total_bytes: number;
      /** The recomputed digest, equal to the bundle's claim. */
      content_sha256: string;
    }
  | {
      ok: false;
      kind: SkillBundleIssueKind;
      /** A stable machine code for the first problem found. */
      reason: string;
      rel_path?: string;
    };

const NAME = /^[A-Za-z0-9_-]+$/;
const DRIVE_LETTER = /^[A-Za-z]:/;
const CONTROL = /[\u0000-\u001f\u007f]/;
/** Windows device names, matched against one path segment at a time (`CON`, `NUL.txt`, `COM1`). */
export const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const invalid = (reason: string, rel_path?: string): SkillBundleResult => ({
  ok: false,
  kind: "skill_invalid_format",
  reason,
  ...(rel_path === undefined ? {} : { rel_path }),
});
const tooLarge = (reason: string, rel_path?: string): SkillBundleResult => ({
  ok: false,
  kind: "skill_too_large",
  reason,
  ...(rel_path === undefined ? {} : { rel_path }),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The reason a path may not be a bundle path, or `null`: POSIX, relative, NFC, no traversal.
 *
 * Windows device names are deliberately absent: they are a creation-time rule, checked in
 * `validateAndDecodeSkillBundle` and never on this read-side helper, so a Skill already on a
 * POSIX disk keeps opening after an upgrade (the same policy as `reserved-names.ts` in core).
 */
export function relPathProblem(relPath: string): string | null {
  if (relPath === "") return "path_empty";
  if (relPath.includes("\\")) return "path_backslash";
  if (relPath.startsWith("/")) return "path_absolute";
  if (DRIVE_LETTER.test(relPath)) return "path_drive_letter";
  if (CONTROL.test(relPath)) return "path_control_character";
  if (relPath.normalize("NFC") !== relPath) return "path_not_nfc";
  for (const segment of relPath.split("/")) {
    if (segment === "") return "path_empty_segment";
    if (segment === "." || segment === "..") return "path_traversal";
  }
  return null;
}

/** The `name` of a `SKILL.md`'s YAML frontmatter, or `null`. Reads plain and quoted scalars only. */
export function readSkillFrontmatterName(markdown: string): string | null {
  const lines = markdown.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trimEnd() !== "---") return null;
  let found: string | null = null;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trimEnd() === "---") return found;
    if (found !== null) continue;
    const match = /^name:[ \t]*(.*)$/.exec(line);
    if (match === null) continue;
    found = scalar(match[1]!);
  }
  return null;
}

function scalar(value: string): string | null {
  const text = value.trim();
  const quote = text[0];
  if (quote === '"' || quote === "'") {
    const end = text.indexOf(quote, 1);
    if (
      end === -1 ||
      text
        .slice(end + 1)
        .replace(/^\s*#.*$/, "")
        .trim() !== ""
    )
      return null;
    return text.slice(1, end);
  }
  const plain = text.replace(/(^|\s+)#.*$/, "").trim();
  if (plain === "" || /^[|>&*!%@`]/.test(plain)) return null;
  return plain;
}

/** Decode a file's `content`, or say why not. The size is judged before any large allocation. */
function decode(
  encoding: string,
  content: string,
  relPath: string,
): { bytes: Uint8Array } | SkillBundleResult {
  if (encoding === "utf8") {
    if (Buffer.byteLength(content, "utf8") > SKILL_LIMITS.maxFileBytes) {
      return tooLarge("file_too_large", relPath);
    }
    return { bytes: Buffer.from(content, "utf8") };
  }
  if (encoding !== "base64") return invalid("encoding_unsupported", relPath);
  // Four characters carry at most three bytes; refuse before decoding what could not fit.
  if (content.length > Math.ceil(SKILL_LIMITS.maxFileBytes / 3) * 4) {
    return tooLarge("file_too_large", relPath);
  }
  if (content.length % 4 !== 0 || !BASE64.test(content))
    return invalid("base64_malformed", relPath);
  const bytes = Buffer.from(content, "base64");
  // Re-encoding catches non-zero padding bits: one set of bytes, one spelling.
  if (bytes.toString("base64") !== content) return invalid("base64_malformed", relPath);
  // The length guard above is an upper bound over padding; the decoded size is the real limit.
  if (bytes.byteLength > SKILL_LIMITS.maxFileBytes) return tooLarge("file_too_large", relPath);
  return { bytes };
}

/**
 * Validate an untrusted bundle and decode its files. Checks run cheapest first, and the first
 * problem is the answer: size limits (`skill_too_large`), then the shape, name and every path,
 * the root `SKILL.md` and its frontmatter name, and last the content digest
 * (`skill_invalid_format` throughout).
 */
export function validateAndDecodeSkillBundle(bundle: unknown): SkillBundleResult {
  if (!isRecord(bundle)) return invalid("bundle_not_object");
  const { name, kind, files, content_sha256: claimed } = bundle;
  if (typeof name !== "string" || !NAME.test(name)) return invalid("name_invalid");
  if (kind !== "skill") return invalid("kind_unsupported");
  if (typeof claimed !== "string") return invalid("content_sha256_missing");
  if (!Array.isArray(files)) return invalid("files_not_array");
  if (files.length > SKILL_LIMITS.maxFiles) return tooLarge("too_many_files");

  const decoded: SkillBundleRawFile[] = [];
  const seen = new Map<string, string>();
  const dirs = new Set<string>();
  let total = 0;
  for (const entry of files as unknown[]) {
    if (!isRecord(entry) || typeof entry.rel_path !== "string") return invalid("file_malformed");
    const relPath = entry.rel_path;
    const problem = relPathProblem(relPath);
    if (problem !== null) return invalid(problem, relPath);
    // A new bundle must be portable to Windows; a bundle already on disk only has to be readable.
    for (const segment of relPath.split("/")) {
      if (WINDOWS_RESERVED.test(segment)) return invalid("path_reserved_name", relPath);
    }
    const folded = relPath.toLowerCase();
    const clash = seen.get(folded);
    if (clash !== undefined)
      return invalid(clash === relPath ? "path_duplicate" : "path_case_collision", relPath);
    if (dirs.has(folded)) return invalid("path_file_directory_collision", relPath);
    const segments = folded.split("/");
    let prefix = "";
    for (let i = 0; i < segments.length - 1; i++) {
      prefix = i === 0 ? segments[0]! : `${prefix}/${segments[i]!}`;
      if (seen.has(prefix)) return invalid("path_file_directory_collision", relPath);
      dirs.add(prefix);
    }
    seen.set(folded, relPath);
    if (typeof entry.encoding !== "string" || typeof entry.content !== "string") {
      return invalid("file_malformed", relPath);
    }
    const file = decode(entry.encoding, entry.content, relPath);
    if (!("bytes" in file)) return file;
    total += file.bytes.byteLength;
    if (total > SKILL_LIMITS.maxTotalBytes) return tooLarge("bundle_too_large");
    decoded.push({ rel_path: relPath, bytes: file.bytes });
  }

  const skillMd = decoded.find((file) => file.rel_path === "SKILL.md");
  if (skillMd === undefined) return invalid("skill_md_missing");
  let markdown: string;
  try {
    markdown = new TextDecoder("utf-8", { fatal: true }).decode(skillMd.bytes);
  } catch {
    return invalid("skill_md_not_utf8", "SKILL.md");
  }
  const frontmatterName = readSkillFrontmatterName(markdown);
  if (frontmatterName === null) return invalid("skill_md_name_missing", "SKILL.md");
  if (frontmatterName !== name) return invalid("skill_md_name_mismatch", "SKILL.md");

  const content_sha256 = computeSkillBundleSha256(decoded);
  if (content_sha256 !== claimed) return invalid("content_sha256_mismatch");
  return { ok: true, name, files: decoded, total_bytes: total, content_sha256 };
}
