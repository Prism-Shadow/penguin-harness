import type { LLMOutcome } from "@prismshadow/penguin-core";
import type { ModelAudioDetectResponse } from "@prismshadow/penguin-library-model";

/** A tenth of a second of audible mono PCM. Send the bytes inline, without a Session file. */
function probeWav(): string {
  const rate = 16_000;
  const samples = rate / 10;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / rate);
    wav.writeInt16LE(Math.round(sample * 8192), 44 + i * 2);
  }
  return wav.toString("base64");
}

export const AUDIO_PROBE_WAV = probeWav();
export const AUDIO_PROBE_PROMPT =
  'Name the sound in this clip in one English word. If no audio arrived, reply "missing".\n<think></think>';

// An endpoint or model id can itself contain "audio". Require a refusal of the input.
const AUDIO_REFUSALS = [
  // MMSP rejects inline data before sending on a transport without audio content parts.
  /\bunknown item type: inline_data(?:\.done)?\b/i,
  /\b(?:do(?:es)? not support|doesn't support|cannot (?:process|accept)|no support for) audio\b/i,
  /\b(?:unsupported|invalid (?:content )?type)[: '"`]*(?:input_audio|audio)\b/i,
  /\b(?:unsupported modality|modality (?:is )?not supported)[: '"`]*audio\b/i,
  /\b(?:input_audio|audio(?: input| content| modality)?)['"` ]*(?:is |are )?(?:not supported|unsupported|not allowed|not accepted)\b/i,
];

// A text-only fallback can still say "ok". Keep the sound out of the prompt so that a
// positive reply has to identify it. An unexpected description leaves the setting alone.
const TONE = /^(?:a )?(?:beep|tone|sine(?: wave)?|beeping)[.!]?$/i;

export function classifyAudioProbe(
  result: LLMOutcome,
  answer: string,
): ModelAudioDetectResponse["outcome"] {
  if (result.errorCode === "auth" || result.errorCode === "denied") return "failed";
  const detail = result.status === "completed" ? answer : (result.errorMessage ?? "");
  if (AUDIO_REFUSALS.some((pattern) => pattern.test(detail))) return "unsupported";
  return result.status === "completed" && TONE.test(answer.trim()) ? "supported" : "failed";
}
