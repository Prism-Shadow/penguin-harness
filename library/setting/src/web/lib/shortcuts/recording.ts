/**
 * The one recording of new keys that the Keyboard page can have, for a command and from a place: the
 * button in the command's row, or Change under the drawn keyboard. While it runs, it owns the
 * keyboard through window capture listeners that stop propagation, so Escape cancels it without also
 * leaving Settings, and a chord that is a command runs nothing. The steps are recorder.ts's.
 *
 * It lives outside React so that a held key draws only what shows the recording: the control it was
 * started from, and the drawn keyboard.
 */
import { useSyncExternalStore } from "react";
import {
  currentPlatform,
  isBindableChord,
  isModifierCode,
  keptFor,
  keyboardLayout,
  type Chord,
  type CommandId,
} from "@prismshadow/penguin-web/internal";
import {
  RECORDER_IDLE,
  recorderRelease,
  recorderStart,
  recorderStep,
  type RecorderNotice,
  type RecorderState,
} from "./recorder";

export type RecordingPlace = "row" | "drawing";

interface Recording {
  id: CommandId;
  place: RecordingPlace;
  state: RecorderState;
  commit: (chord: Chord | null) => void;
}

/** On what may be pressed without ending a recording: the control it began at, the drawn keys. */
export const KEEPS_RECORDING = "data-keeps-recording";

let current: Recording | null = null;
const listeners = new Set<() => void>();

const kept = (chord: Chord) => keptFor(chord, currentPlatform(), keyboardLayout());

function set(next: Recording | null): void {
  if (next === current) return;
  current = next;
  for (const listener of [...listeners]) listener();
}

function onKeyDown(event: KeyboardEvent): void {
  if (current === null) return;
  event.preventDefault();
  event.stopPropagation();
  const { state, commit } = recorderStep(current.state, event, currentPlatform(), kept);
  if (state.phase === "recording") return set({ ...current, state });
  const chosen = current.commit;
  stopRecording();
  if (commit !== undefined) chosen(commit);
}

function onKeyUp(event: KeyboardEvent): void {
  if (current === null || !isModifierCode(event.code)) return;
  const state = recorderRelease(current.state);
  if (state !== current.state) set({ ...current, state });
}

function onPointerDown(event: PointerEvent): void {
  const keeps =
    event.target instanceof Element && event.target.closest(`[${KEEPS_RECORDING}]`) !== null;
  if (!keeps) stopRecording();
}

export function startRecording(
  id: CommandId,
  place: RecordingPlace,
  commit: (chord: Chord | null) => void,
): void {
  if (current === null) {
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerdown", onPointerDown, true);
  }
  set({ id, place, state: recorderStart(), commit });
}

export function stopRecording(): void {
  if (current === null) return;
  window.removeEventListener("keydown", onKeyDown, true);
  window.removeEventListener("keyup", onKeyUp, true);
  window.removeEventListener("pointerdown", onPointerDown, true);
  set(null);
}

/** Ends the recording if it is this one: its control lost the focus, or left the page. */
export function stopRecordingAt(id: CommandId, place: RecordingPlace): void {
  if (current?.id === id && current.place === place) stopRecording();
}

/**
 * A key chosen on the drawing while a recording runs: taken, or refused as its press would be. Esc
 * and Backspace alone cancel and clear, as they do pressed.
 */
export function recordChord(chord: Chord): void {
  if (current === null) return;
  const { commit } = current;
  if (!chord.mod && !chord.ctrl && !chord.alt && !chord.shift) {
    if (chord.code === "Escape") return stopRecording();
    if (chord.code === "Backspace") {
      stopRecording();
      return commit(null);
    }
  }
  const refuse = (notice: RecorderNotice) =>
    set({ ...current!, state: { phase: "recording", preview: null, notice } });
  if (!isBindableChord(chord, currentPlatform())) return refuse("needsModifier");
  const item = kept(chord);
  if (item !== null) return refuse({ kept: item });
  stopRecording();
  commit(chord);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** This control's own recording: idle while another's runs. */
export function useRecorderState(id: CommandId | null, place: RecordingPlace): RecorderState {
  const read = () =>
    current !== null && current.id === id && current.place === place
      ? current.state
      : RECORDER_IDLE;
  return useSyncExternalStore(subscribe, read, () => RECORDER_IDLE);
}

/** The command whose keys are being recorded, wherever that began. */
export function useRecordedCommand(): CommandId | null {
  return useSyncExternalStore(
    subscribe,
    () => current?.id ?? null,
    () => null,
  );
}
