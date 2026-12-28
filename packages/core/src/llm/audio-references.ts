/**
 * Resolving a user audio record whose `data` is a `penguin-file:` reference — a clip the Session
 * wrote to its scratchpad (see `@prismshadow/amsp/records` audio-input.ts, PRFC-0041) — back into
 * the bytes GenerativeModel sends.
 *
 * Containment is image-references.ts's own rule (`resolveImageReference`): a bare file name whose
 * real path sits directly in the scratchpad's. The memo keeps a referenced clip one byte string —
 * keyed by real path, mtime and size — so a turn, its retry and a resumed Session's rebuilt
 * history send the same bytes and a provider's prompt cache keeps the prefix. It is process-wide
 * and bounded by size, oldest first out.
 */
import fs from "node:fs";
import {
  isAudioFileReference,
  isImageFileReference,
  parseAudioFileReference,
} from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { resolveImageReference } from "./image-references.js";

/** The memo's ceiling, in bytes (~64 MB of audio); the oldest entries go first. */
const MEMO_MAX_BYTES = 64 * 1024 * 1024;

/** real path + mtime + size -> the clip's bytes. Insertion order = age. */
const memo = new Map<string, Buffer>();
let memoBytes = 0;

/**
 * The bytes a referenced clip sends as, or null when the file is unavailable: no well-formed
 * reference, missing, unreadable, not a file, or outside the scratchpad.
 */
export function audioReferenceBytes(scratchpadDir: string, data: string): Buffer | null {
  const real = resolveImageReference(scratchpadDir, data);
  if (real === null) return null;
  let key: string;
  try {
    const st = fs.statSync(real);
    if (!st.isFile()) return null;
    key = `${real}\0${st.mtimeMs}\0${st.size}`;
  } catch {
    return null;
  }
  const hit = memo.get(key);
  if (hit !== undefined) {
    memo.delete(key);
    memo.set(key, hit);
    return hit;
  }
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(real);
  } catch {
    return null;
  }
  memo.set(key, bytes);
  memoBytes += bytes.length;
  for (const [oldest, value] of memo) {
    if (memoBytes <= MEMO_MAX_BYTES || oldest === key) break;
    memo.delete(oldest);
    memoBytes -= value.length;
  }
  return bytes;
}

/** What stands in for a referenced clip whose file is gone: one line the model reads instead. */
export function unavailableAudioNote(data: string): string {
  const name = parseAudioFileReference(data) ?? data;
  return `[attached audio unavailable: ${name} is no longer in the session scratchpad]`;
}

/**
 * What stands in for a referenced clip when the context's model takes no audio,
 * for example after a model switch. MMSP would refuse the item.
 */
export const AUDIO_NOT_SENT_NOTE =
  "[attached audio not sent: this model does not take audio input]";

/**
 * Whether thinking in `history` stands behind an image or a clip that can't be sent any more, its
 * file gone from the scratchpad or audio no longer taken: a line of text goes in its place, so what
 * the thinking was written behind has changed.
 */
export function thoughtBehindLostFile(
  history: readonly AmspRecord[],
  scratchpadDir: string,
  audioInput: boolean,
): boolean {
  const lost = history.findIndex(({ payload }) => {
    const p = payload as { type?: string; image_url?: string; data?: string };
    if (p.type === "image_url" && isImageFileReference(p.image_url ?? "")) {
      return resolveImageReference(scratchpadDir, p.image_url!) === null;
    }
    return (
      p.type === "inline_data" &&
      isAudioFileReference(p.data ?? "") &&
      (!audioInput || resolveImageReference(scratchpadDir, p.data!) === null)
    );
  });
  return (
    lost >= 0 &&
    history
      .slice(lost)
      .some(({ payload }) =>
        ["thinking", "inline_thinking"].includes((payload as { type?: string }).type ?? ""),
      )
  );
}
