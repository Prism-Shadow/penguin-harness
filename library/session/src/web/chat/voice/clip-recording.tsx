/**
 * Recording sound into the message, for a model that hears audio (PRFC-0041): a WAV, attached as a
 * clip to be heard before it is sent.
 *
 * What was said is kept like what was typed: leaving the conversation, hiding the page or reaching
 * ten minutes ends the recording and attaches it to the message it was begun for. Only Cancel and
 * Esc drop it. While the browser still asks for the microphone, leaving withdraws the question.
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { toast } from "@prismshadow/penguin-kit";
import { S, useEscLayer } from "@prismshadow/penguin-web/internal";
import { RECORDING_MAX_SECONDS, recordingFileName } from "../audio-clips";
import { silenceClips } from "../audio-tile";
import { canRecordSpeech, recordsPcm } from "./recording";
import { RecordButton, RecordingStrip } from "./recording-parts";
import { recordingFault, useOnHide, useRecording } from "./use-recording";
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
  const { phase, microphone, job, finish, cancel, run } = useRecording();
  const latest = useRef({ onClip, onEnd });
  useLayoutEffect(() => {
    latest.current = { onClip, onEnd };
  });
  /** Ends it with what there is. */
  const keep = useCallback(() => (finish.current ? finish.current() : cancel()), [finish, cancel]);
  useOnHide(keep);
  useEffect(() => keep, [keep]);
  const dismiss = () => {
    cancel();
    onEnd();
  };
  useEscLayer(phase !== "idle", dismiss);

  useEffect(() => {
    if (phase !== "recording") return;
    const full = window.setTimeout(() => {
      finish.current?.();
      toast.info(S.chat.recordingFull);
    }, RECORDING_MAX_SECONDS * 1000);
    return () => window.clearTimeout(full);
  }, [phase, finish]);

  const start = async () => {
    if (job.current) return;
    if (!canRecordSpeech() || !recordsPcm()) {
      toast.error(S.voice.unsupported);
      return;
    }
    // Nothing the page plays goes into the recording.
    reading?.stop();
    silenceClips();
    const deliver = latest.current.onClip();
    const startedAt = new Date();
    await run(
      async (_signal, record) => {
        const blob = await record();
        if (!blob.size) return void toast.info(S.chat.recordingSilent);
        if (!blob.type.startsWith("audio/wav")) throw new Error("recording_failed");
        deliver(new File([blob], recordingFileName(startedAt), { type: "audio/wav" }));
      },
      (e) => toast.error(recordingFault(e, S.chat.recordDenied) ?? S.voice.recordFailed),
    );
  };

  /** Whether a recording is under way, as the composer needs it while it goes. */
  const running = useCallback(() => finish.current !== null, [finish]);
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
