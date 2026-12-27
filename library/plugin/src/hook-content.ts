/**
 * What a hook package is, for the consent it takes (hook-consent.ts): its files and the values of
 * its settings, as one value that can be hashed, kept, compared and shown.
 *
 * The icon beside the manifest is not part of it: it is no program, so it is neither shown nor put
 * where the package runs from. Everything else is, and a file that cannot be shown in full (not
 * text, or text with characters that hide what it says) keeps a proposal from being made at all.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { isIconFileName, parseHookManifest } from "@prismshadow/penguin-core";
import type { HookManifest } from "@prismshadow/penguin-core";
import type { HookTouch } from "./types.js";

export interface HookContent {
  /** Text files by their path in the package, `/`-separated. */
  files: Record<string, string>;
  /** Files that are not UTF-8 text, base64. Only content a person installed can hold one. */
  binary?: Record<string, string>;
  settings: Record<string, number>;
}

/** The most a proposal may hold: the user is to read all of it. */
export const PROPOSAL_MAX_FILES = 20;
export const PROPOSAL_MAX_BYTES = 64 * 1024;
/** A package folder larger than this is not read: nobody installed it. */
const FOLDER_MAX_BYTES = 20 * 1024 * 1024;

const sorted = (record: Record<string, unknown> | undefined) =>
  Object.entries(record ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** The identity of a package's content; `""` for a package that is not there. */
export function hashOf(content: HookContent | null): string {
  if (content === null) return "";
  const parts = [sorted(content.files), sorted(content.binary), sorted(content.settings)];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

/** Reads a package folder. Symbolic links are left out: what they point at is not in the package. */
export async function readPackage(dir: string): Promise<HookContent> {
  const content: HookContent = { files: {}, settings: {} };
  const binary: Record<string, string> = {};
  let total = 0;
  const walk = async (at: string, prefix: string): Promise<void> => {
    for (const entry of await fs.readdir(at, { withFileTypes: true })) {
      const rel = `${prefix}${entry.name}`;
      const file = path.join(at, entry.name);
      if (entry.isDirectory()) await walk(file, `${rel}/`);
      if (!entry.isFile() || (prefix === "" && isIconFileName(entry.name))) continue;
      total += (await fs.stat(file)).size;
      if (total > FOLDER_MAX_BYTES) throw new Error("the package is too large to read");
      const bytes = await fs.readFile(file);
      const text = bytes.toString("utf8");
      if (Buffer.from(text, "utf8").equals(bytes)) content.files[rel] = text;
      else binary[rel] = bytes.toString("base64");
    }
  };
  await walk(dir, "");
  return Object.keys(binary).length > 0 ? { ...content, binary } : content;
}

/** The files as a folder writer takes them. */
export function filesOf(content: HookContent): [string, string | Uint8Array][] {
  return [
    ...Object.entries(content.files),
    ...Object.entries(content.binary ?? {}).map(([rel, data]): [string, Uint8Array] => [
      rel,
      Buffer.from(data, "base64"),
    ]),
  ];
}

/** The package's manifest as it reads in `dir`; null when the content is no hook package. */
export function manifestOf(name: string, content: HookContent, dir: string): HookManifest | null {
  const text = content.files["hooks.json"];
  const manifest = text === undefined ? null : parseHookManifest(dir, text);
  return manifest === null ? null : { ...manifest, name };
}

/** The declared settings at `values`, each inside its range; a value for a setting not declared is dropped. */
export function settingsFor(
  manifest: HookManifest | null,
  values: Record<string, unknown>,
): Record<string, number> {
  const settings: Record<string, number> = {};
  for (const [name, declared] of Object.entries(manifest?.settings ?? {})) {
    const value = values[name];
    settings[name] = Number.isSafeInteger(value)
      ? Math.min(declared.max, Math.max(declared.min, value as number))
      : declared.default;
  }
  return settings;
}

// Bidirectional controls and characters without a width make code read as something it is not.
const HIDING = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad\u{e0000}-\u{e007f}]/u;
// Other control characters; tab, line feed and carriage return are ordinary in code.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/** Why the content cannot be put to the user, or null when all of it can be shown. */
export function unshowable(content: HookContent): string | null {
  if (Object.keys(content.binary ?? {}).length > 0) return "a file is not text";
  const files = Object.entries(content.files);
  if (files.length > PROPOSAL_MAX_FILES) return `more than ${PROPOSAL_MAX_FILES} files`;
  if (files.reduce((n, [, text]) => n + Buffer.byteLength(text), 0) > PROPOSAL_MAX_BYTES) {
    return `more than ${PROPOSAL_MAX_BYTES / 1024} KB`;
  }
  const hidden = files.find(([rel, text]) =>
    [rel, text].some((part) => HIDING.test(part) || CONTROL.test(part)),
  );
  return hidden === undefined ? null : `${JSON.stringify(hidden[0])} has invisible characters`;
}

const TOUCHES: [HookTouch, RegExp][] = [
  ["programs", /child_process|\bworker_threads\b|\bcluster\b/],
  [
    "network",
    /\bfetch\s*\(|["'`](?:node:)?(?:https?|http2|net|tls|dgram|dns)["'`/]|WebSocket|https?:\/\//,
  ],
  [
    "writes",
    /\b(?:write|append|copy|truncate|rename|unlink|rm|mkdir|chmod|symlink|cp|open)\w*\s*\(|createWriteStream/,
  ],
  ["environment", /process\s*(?:\.|\[\s*["'`])\s*env/],
  // Code that is not on the page: made up at run time, or loaded from outside the package.
  [
    "unseen",
    /\beval\b|\bFunction\s*\(|\bimport\s*\(|createRequire|["'`](?:node:)?(?:vm|module)["'`]|\b(?:from|import|require)\s*\(?\s*["'`](?:\.\.\/|\/|file:|data:)|atob|base64|fromCharCode/,
  ],
];

/** What the code gives away about itself. A reading aid: code can do what no pattern finds. */
export function touchesOf(content: HookContent, manifest: HookManifest | null): HookTouch[] {
  // Every hook answers on its output; that is no file it writes.
  const code = Object.values(content.files)
    .join("\n")
    .replaceAll(/\bprocess\s*\.\s*std(?:out|err)\s*\.\s*write\b/g, "answer");
  const found = TOUCHES.filter(([, pattern]) => pattern.test(code)).map(([touch]) => touch);
  const approves = (manifest?.pre_tool_use.length ?? 0) > 0 && /["'`]allow["'`]/.test(code);
  return approves ? ["approvals", ...found] : found;
}
