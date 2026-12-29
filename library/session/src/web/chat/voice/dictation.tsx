/**
 * Dictation into the message. `trigger` is the record button before Send, which stays there for
 * the whole dictation, so that Send never moves; `strip` takes the place of the toolbar's left side
 * meanwhile: cancel, then the time and the level, or the step that is running. `active` is true
 * until the text is in or the dictation is cancelled, and Send and Enter wait for that time.
 *
 * The recording goes to the multimodal tools plugin's speech recognition, then, where the Project
 * turned that on, to its text model for editing.
 */
import { useLayoutEffect, useRef } from "react";
import { toast } from "@prismshadow/penguin-kit";
import {
  S,
  apiErrorText,
  boundToolModel,
  getVoicePolish,
  polishTranscript,
  transcribeRecording,
  useEscLayer,
} from "@prismshadow/penguin-web/internal";

import { canRecordSpeech, recordingData } from "./recording";
import { RecordButton, RecordingStrip } from "./recording-parts";
import { recordingFault, useOnHide, useRecording } from "./use-recording";
import { useVoice } from "./voice-scope";

/** `spoken` in place of the selection, with a space where two Latin words would run together. */
export function joinSpoken(
  text: string,
  start: number,
  end: number,
  spoken: string,
): { text: string; caret: number } {
  const ends = (words: string) => /[\p{Script=Latin}\d]$/u.test(words);
  const begins = (words: string) => /^[\p{Script=Latin}\d]/u.test(words);
  const [before, after] = [text.slice(0, start), text.slice(end)];
  const head =
    before +
    (ends(before) && begins(spoken) ? " " : "") +
    spoken +
    (ends(spoken) && begins(after) ? " " : "");
  return { text: head + after, caret: head.length };
}

export function useDictation({
  insert,
  disabled,
}: {
  insert: (text: string) => void;
  disabled: boolean;
}) {
  const scope = useVoice();
  const canDictate = boundToolModel(scope?.bindings, "s2t") !== undefined;
  const { phase, microphone, job, finish, cancel, run, goTo } = useRecording<
    "transcribing" | "polishing"
  >();
  const button = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const target = useRef(insert);
  useLayoutEffect(() => {
    target.current = insert;
  }, [insert]);
  const dismiss = () => {
    returnFocus.current = true;
    cancel();
  };
  useLayoutEffect(() => {
    if (phase === "idle" && returnFocus.current) {
      returnFocus.current = false;
      button.current?.focus();
    }
  }, [phase]);
  useLayoutEffect(
    () => cancel,
    [scope?.projectId, scope?.server, scope?.sessionId, scope?.active, canDictate, cancel],
  );
  useOnHide(cancel);
  useEscLayer(phase !== "idle", dismiss);
  if (!scope || !canDictate) return { trigger: null, strip: null, active: false };

  const { projectId, server } = scope;
  const session = scope.sessionId ? { sessionId: scope.sessionId } : {};
  /** The words in better order, where the Project asked for that; else as they were heard. */
  const polished = async (heard: string, signal: AbortSignal) => {
    const polish = await getVoicePolish(projectId, server, signal).catch(() => null);
    signal.throwIfAborted();
    if (!polish?.enabled || !polish.model) return heard;
    goTo("polishing");
    try {
      const { text } = await polishTranscript(
        projectId,
        server,
        { text: heard, ...session },
        signal,
      );
      if (text?.trim()) return text.trim();
    } catch {
      signal.throwIfAborted();
    }
    toast.info(S.voice.original);
    return heard;
  };
  const record = () => {
    if (!scope.active || job.current) return;
    if (!canRecordSpeech()) return toast.error(S.voice.unsupported);
    scope.stop();
    return run(
      async (signal, capture) => {
        if (boundToolModel(await scope.readCurrent(signal), "s2t") === undefined) return;
        const blob = await capture();
        if (!blob.size) return void toast.info(S.voice.empty);
        goTo("transcribing");
        const audio = await recordingData(blob);
        signal.throwIfAborted();
        const heard = await transcribeRecording(projectId, server, { audio, ...session }, signal);
        signal.throwIfAborted();
        const words = heard.text?.trim();
        if (!words) return void toast.info(S.voice.empty);
        const text = await polished(words, signal);
        signal.throwIfAborted();
        target.current(text);
      },
      (e) => toast.error(recordingFault(e, S.voice.denied) ?? apiErrorText(e)),
    );
  };
  const recording = phase === "recording";
  const label = phase === "idle" ? S.voice.record : recording ? S.voice.finish : S.voice[phase];
  const trigger = (
    <RecordButton
      ref={button}
      status={phase === "idle" ? "idle" : recording ? "recording" : "waiting"}
      label={label}
      disabled={disabled}
      onClick={() => {
        if (phase === "idle") void record();
        else finish.current?.();
      }}
    />
  );
  if (phase === "idle") return { trigger, strip: null, active: false };
  return {
    trigger,
    active: true,
    strip: (
      <RecordingStrip
        label={S.voice.record}
        cancelLabel={S.voice.cancel}
        onCancel={dismiss}
        microphone={recording ? microphone : null}
        step={S.voice[phase]}
      />
    ),
  };
}
