/**
 * Recording sound into the message, for a model that hears audio (PRFC-0041), started from the
 * composer's "+" menu. The capture is the dictation's (16 kHz mono WAV, recording.ts), and so are
 * the finish button before Send and the strip; the WAV is attached as a clip named
 * `recording-<hhmmss>.wav`, to be heard before it is sent.
 *
 * What was said is kept like what was typed: leaving the conversation, hiding the page or reaching
 * ten minutes ends the recording and attaches it to the message it was begun for. Only Cancel and
 * Esc drop it. While the browser still asks for the microphone there is nothing to keep, and
 * leaving withdraws the question.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toastError, toastInfo, useEscLayer } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { RECORDING_MAX_SECONDS, recordingFileName } from "../audio-clips";
import { silenceClips } from "../audio-tile";
import { canRecordSpeech, captureSpeech, recordsPcm } from "./recording";
import { RecordButton, RecordingStrip, type Microphone } from "./recording-parts";
import { useVoice } from "./voice-scope";

export function useClipRecording({
  onClip,
  onEnd,
}: {
  /** Takes the recording; asked for when it begins, since the composer may be gone when it ends. */
  onClip: () => (file: File) => void;
  /** A press ended it here: the keyboard goes back to the text. */
  onEnd: () => void;
}) {
  const reading = useVoice();
  const [phase, setPhase] = useState<"idle" | "permission" | "recording">("idle");
  const [microphone, setMicrophone] = useState<Microphone | null>(null);
  const job = useRef<AbortController | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const latest = useRef({ onClip, onEnd });
  useLayoutEffect(() => {
    latest.current = { onClip, onEnd };
  });

  const cancel = useCallback(() => {
    job.current?.abort();
    job.current = null;
    finish.current = null;
    setMicrophone(null);
    setPhase("idle");
  }, []);
  /** Ends it with what there is. */
  const keep = useCallback(() => (finish.current ? finish.current() : cancel()), [cancel]);
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) keep();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", keep);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", keep);
      keep();
    };
  }, [keep]);
  const dismiss = () => {
    cancel();
    onEnd();
  };
  useEscLayer(phase !== "idle", dismiss);

  useEffect(() => {
    if (phase !== "recording") return;
    const full = window.setTimeout(() => {
      finish.current?.();
      toastInfo(S.chat.recordingFull);
    }, RECORDING_MAX_SECONDS * 1000);
    return () => window.clearTimeout(full);
  }, [phase]);

  const start = async () => {
    if (job.current) return;
    if (!canRecordSpeech() || !recordsPcm()) {
      toastError(S.voice.unsupported);
      return;
    }
    // Nothing the page plays goes into the recording.
    reading?.stop();
    silenceClips();
    const task = new AbortController();
    job.current = task;
    setPhase("permission");
    const deliver = latest.current.onClip();
    const startedAt = new Date();
    try {
      const blob = await captureSpeech(task.signal, (stop, stream, context) => {
        finish.current = stop;
        setMicrophone({ stream, context });
        setPhase("recording");
      });
      task.signal.throwIfAborted();
      if (!blob.size) {
        toastInfo(S.chat.recordingSilent);
        return;
      }
      if (!blob.type.startsWith("audio/wav")) throw new Error("recording_failed");
      deliver(new File([blob], recordingFileName(startedAt), { type: "audio/wav" }));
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
  };

  /** Whether a recording is under way, as the composer needs it while it goes. */
  const running = useCallback(() => finish.current !== null, []);
  if (phase === "idle") return { start, running, active: false, trigger: null, strip: null };
  const recording = phase === "recording";
  return {
    start,
    running,
    active: true,
    trigger: (
      <RecordButton
        status={recording ? "recording" : "waiting"}
        label={recording ? S.voice.finish : S.voice.permission}
        onClick={() => {
          finish.current?.();
          onEnd();
        }}
      />
    ),
    strip: (
      <RecordingStrip
        label={S.chat.recordAudio}
        cancelLabel={S.chat.cancelRecording}
        onCancel={dismiss}
        microphone={recording ? microphone : null}
        step={S.voice.permission}
      />
    ),
  };
}
