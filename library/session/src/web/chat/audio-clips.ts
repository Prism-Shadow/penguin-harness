/**
 * The composer's audio clips (PRFC-0041): which picked files the model hears as audio, and how
 * a microphone recording becomes one.
 *
 * Only WAV and MP3 go as audio — the formats every audio-capable endpoint accepts (OpenRouter
 * takes nothing else) — and at most 20 MB, the server's per-clip ceiling. Anything else, and
 * every file on a model that takes no audio, stays an ordinary file attachment.
 *
 * A recording comes from the dictation's capture (voice/recording.ts), which is already 16 kHz
 * mono 16-bit WAV: ten minutes stay under the 20 MB ceiling (about 19 MB).
 */
import { AUDIO_EXTENSIONS } from "@prismshadow/penguin-ui";

/** The server's per-clip ceiling (`INPUT_AUDIO_MAX_MB`): a larger file goes as a file attachment. */
export const AUDIO_CLIP_MAX_MB = 20;
/** A recording stops on its own after this long. */
export const RECORDING_MAX_SECONDS = 10 * 60;

/** The lower-cased extension of a file name, or "" without one. */
function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Whether a file name reads as audio a browser plays (the transcript's play button, the hint). */
export function isAudioFileName(name: string): boolean {
  return AUDIO_EXTENSIONS.includes(extensionOf(name));
}

/**
 * The MIME a picked file is sent as audio under, or null when it is not WAV / MP3. The browser's
 * own type is trusted first; a file it could not type (an empty `type`) is judged by extension.
 */
export function audioClipMime(file: {
  name: string;
  type: string;
}): "audio/wav" | "audio/mpeg" | null {
  const type = file.type.toLowerCase();
  if (["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"].includes(type))
    return "audio/wav";
  if (["audio/mpeg", "audio/mp3"].includes(type)) return "audio/mpeg";
  if (type !== "") return null;
  const ext = extensionOf(file.name);
  return ext === "wav" ? "audio/wav" : ext === "mp3" ? "audio/mpeg" : null;
}

/** Splits picked files into the ones the model hears as audio and the rest (order kept in each). */
export function splitAudioClips<T extends { name: string; type: string; size: number }>(
  files: readonly T[],
): { clips: T[]; rest: T[] } {
  const clips: T[] = [];
  const rest: T[] = [];
  for (const file of files) {
    const fits = file.size <= AUDIO_CLIP_MAX_MB * 1024 * 1024;
    (fits && audioClipMime(file) !== null ? clips : rest).push(file);
  }
  return { clips, rest };
}

/** A base64 data URL relabelled with `mime`, so the server reads the type it accepts. */
export function withAudioMime(dataUrl: string, mime: string): string {
  const comma = dataUrl.indexOf(",");
  return `data:${mime};base64,${dataUrl.slice(comma + 1)}`;
}

/** `recording-<hhmmss>.wav`, by the local clock. */
export function recordingFileName(at: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `recording-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.wav`;
}
