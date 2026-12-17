/**
 * Recording an audio clip for a model that hears audio (PRFC-0041), started from the composer's
 * "+" menu. It is the dictation's recording with a different end: the same capture (16 kHz mono
 * WAV, recording.ts), the same strip in place of the toolbar's left group (cancel, then the
 * elapsed time and the level meter) and the same finish square before Send — but the WAV is
 * staged as an audio tile named `recording-<hhmmss>.wav` instead of being transcribed.
 *
 * A recording stops on its own at ten minutes. Esc cancels through the shared Escape stack;
 * hiding the page cancels too, as a dictation does.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ICONS,
  MicrophoneMeter,
  RecordButton,
  ToolbarTrigger,
  toastError,
  toastInfo,
  useEscLayer,
  useMicrophoneLevels,
} from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { RECORDING_MAX_SECONDS, recordingFileName } from "../audio-clips";
import { canRecordSpeech, captureSpeech, recordsPcm } from "./recording";

type Phase = "idle" | "permission" | "recording";

function ClipMeter({ stream, context }: { stream: MediaStream; context?: AudioContext }) {
  const levels = useMicrophoneLevels(stream, context);
  return (
    <MicrophoneMeter
      {...levels}
      labels={{
        level: S.voice.inputLevel,
        quiet: S.voice.quiet,
        sound: S.voice.soundDetected,
        recording: S.voice.recording,
      }}
    />
  );
}

export function useClipRecording({ onClip }: { onClip: (file: File) => void }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [microphone, setMicrophone] = useState<{
    stream: MediaStream;
    context?: AudioContext;
  } | null>(null);
  const job = useRef<AbortController | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const deliver = useRef(onClip);
  deliver.current = onClip;

  const cancel = useCallback(() => {
    job.current?.abort();
    job.current = null;
    finish.current = null;
    setMicrophone(null);
    setPhase("idle");
  }, []);
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) cancel();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", cancel);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", cancel);
      cancel();
    };
  }, [cancel]);
  useEscLayer(phase !== "idle", cancel);

  // The ten-minute cap: finish the recording as if the square were pressed.
  useEffect(() => {
    if (phase !== "recording") return;
    const timer = window.setTimeout(() => finish.current?.(), RECORDING_MAX_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const start = useCallback(async () => {
    if (job.current) return;
    if (!canRecordSpeech() || !recordsPcm()) {
      toastError(S.voice.unsupported);
      return;
    }
    const task = new AbortController();
    job.current = task;
    setPhase("permission");
    const startedAt = new Date();
    try {
      const blob = await captureSpeech(task.signal, (stop, stream, context) => {
        finish.current = stop;
        setMicrophone({ stream, context });
        setPhase("recording");
      });
      task.signal.throwIfAborted();
      if (!blob.size) {
        toastInfo(S.voice.empty);
        return;
      }
      // A browser without an audio worklet records in its own format, which not every model
      // takes: only a WAV becomes a clip.
      if (!blob.type.startsWith("audio/wav")) throw new Error("recording_failed");
      deliver.current(new File([blob], recordingFileName(startedAt), { type: "audio/wav" }));
    } catch (e) {
      if (!task.signal.aborted) {
        const denied =
          e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
        toastError(
          denied
            ? S.chat.recordDenied
            : e instanceof RangeError
              ? S.voice.tooLarge
              : S.voice.recordFailed,
        );
      }
    } finally {
      if (job.current === task) {
        job.current = null;
        finish.current = null;
        setMicrophone(null);
        setPhase("idle");
      }
    }
  }, []);

  if (phase === "idle") return { start, active: false, trigger: null, strip: null };
  const recording = phase === "recording";
  return {
    start,
    active: true,
    trigger: (
      <RecordButton
        state={recording ? "recording" : "waiting"}
        label={recording ? S.voice.finish : S.voice.permission}
        onClick={() => finish.current?.()}
      />
    ),
    strip: (
      <div role="group" aria-label={S.chat.recordAudio} className="flex min-w-0 items-center gap-1">
        <ToolbarTrigger glyph={ICONS.cross} ariaLabel={S.chat.cancelRecording} onClick={cancel} />
        {recording && microphone ? (
          <ClipMeter {...microphone} />
        ) : (
          <span role="status" className="truncate whitespace-nowrap px-1 text-xs text-fg-muted">
            {S.voice.permission}
          </span>
        )}
      </div>
    ),
  };
}
