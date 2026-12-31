/** One recording from the microphone, and the work done with it: dictation and a clip share it. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { S } from "@prismshadow/penguin-web/internal";

import { captureSpeech } from "./recording";
import type { Microphone } from "./recording-parts";

export function useRecording<Step extends string = never>() {
  const [phase, setPhase] = useState<"idle" | "permission" | "recording" | Step>("idle");
  const [microphone, setMicrophone] = useState<Microphone | null>(null);
  const job = useRef<AbortController | null>(null);
  /** Ends the recording with what there is; null while none is under way. */
  const finish = useRef<(() => void) | null>(null);
  const reset = useCallback(() => {
    job.current = null;
    finish.current = null;
    setMicrophone(null);
    setPhase("idle");
  }, []);
  const cancel = useCallback(() => {
    job.current?.abort();
    reset();
  }, [reset]);
  /**
   * Asks for the microphone and gives `work` the way to record. What goes wrong is told to
   * `failed`, unless it was cancelled.
   */
  const run = async (
    work: (signal: AbortSignal, record: () => Promise<Blob>) => Promise<void>,
    failed: (e: unknown) => void,
  ) => {
    const task = new AbortController();
    const { signal } = task;
    job.current = task;
    setPhase("permission");
    const record = async () => {
      const blob = await captureSpeech(signal, (stop, stream, context) => {
        finish.current = stop;
        setMicrophone({ stream, context });
        setPhase("recording");
      });
      signal.throwIfAborted();
      return blob;
    };
    try {
      await work(signal, record);
    } catch (e) {
      if (!signal.aborted) failed(e);
    } finally {
      if (job.current === task) reset();
    }
  };
  /** The recording is over, and `step` works on it. */
  const goTo = (step: Step) => {
    finish.current = null;
    setMicrophone(null);
    setPhase(step);
  };
  return { phase, microphone, job, finish, cancel, run, goTo };
}

/** Runs `leave` when the page is hidden or goes. */
export function useOnHide(leave: () => void): void {
  const latest = useRef(leave);
  useLayoutEffect(() => {
    latest.current = leave;
  });
  useEffect(() => {
    const hidden = () => document.hidden && latest.current();
    const gone = () => latest.current();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", gone);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", gone);
    };
  }, []);
}

/** Why the recording failed, in words; undefined for what isn't about the microphone. */
export function recordingFault(e: unknown, denied: string): string | undefined {
  if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError"))
    return denied;
  if (e instanceof RangeError) return S.voice.tooLarge;
  return e instanceof Error && e.message === "recording_failed" ? S.voice.recordFailed : undefined;
}
