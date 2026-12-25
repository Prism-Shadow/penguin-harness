/**
 * The control on a Shortcuts settings row: a button showing the current chord (or "not set"),
 * which on activation records the next key combination pressed. While recording it owns the
 * keyboard through a window capture listener that stops propagation — the portal-panel trick —
 * so Escape cancels the recording without also closing the settings dialog. The state machine
 * is lib/shortcuts/recorder.ts; this component only draws it and wires the DOM.
 *
 * The button keeps one width in every state, and what recording has to say (how to cancel or
 * clear, or why a key was not taken) shows in the button's own tooltip, held open while it
 * records: nothing is added under the row, so the list never moves. The same words are a polite
 * status for a screen reader, which hears the button by its command and its keys.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";

import {
  S,
  ChordKbd,
  isModifierCode,
  keptFor,
  keyboardLayout,
  formatChord,
  currentPlatform,
} from "@prismshadow/penguin-web/internal";
import {
  RECORDER_IDLE,
  recorderRelease,
  recorderStart,
  recorderStep,
  type RecorderState,
} from "./lib/shortcuts/recorder";
import type { Chord } from "@prismshadow/penguin-web/internal";

export function ShortcutRecorder({
  ref: buttonRef,
  name,
  chord,
  onCommit,
}: {
  ref: RefObject<HTMLButtonElement | null>;
  /** The command the keys run. */
  name: string;
  chord: Chord | null;
  /** A new chord, or null to unbind. */
  onCommit: (chord: Chord | null) => void;
}) {
  const [state, setState] = useState<RecorderState>(RECORDER_IDLE);
  // The listeners below read the live state without re-registering on every keystroke.
  const stateRef = useRef<RecorderState>(state);
  const recording = state.phase === "recording";
  /** The tooltip as the pointer or the keyboard asks for it; recording holds it open. */
  const [hinted, setHinted] = useState(false);

  const update = useCallback((next: RecorderState): void => {
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (!recording) return;
    const platform = currentPlatform();
    const onKeyDown = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      const step = recorderStep(stateRef.current, e, platform, (keys, typed) =>
        keptFor(keys, platform, keyboardLayout(), typed),
      );
      update(step.state);
      if (step.commit !== undefined) onCommit(step.commit);
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (isModifierCode(e.code)) update(recorderRelease(stateRef.current));
    };
    const onPointerDown = (e: PointerEvent): void => {
      if (!buttonRef.current?.contains(e.target as Node)) update(RECORDER_IDLE);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [recording, onCommit, update, buttonRef]);

  const platform = currentPlatform();
  const layout = keyboardLayout() ?? undefined;
  let content: ReactNode;
  /** The same in words: what the button's name says after its command. */
  let said: string;
  if (state.phase === "recording") {
    said =
      state.preview !== null
        ? `${formatChord(state.preview, platform, layout)}…`
        : S.shortcuts.record;
    content = state.preview !== null ? <ChordKbd chord={state.preview} /> : said;
  } else if (chord !== null) {
    said = formatChord(chord, platform, layout);
    content = <ChordKbd chord={chord} />;
  } else {
    said = S.shortcuts.unbound;
    content = <span className="text-muted-foreground">{said}</span>;
  }

  const recordingHint =
    state.phase !== "recording"
      ? null
      : state.notice === null
        ? S.shortcuts.recordHint
        : state.notice === "needsModifier"
          ? S.shortcuts.needsModifier
          : S.shortcuts.kept(S.shortcuts.keptNames[state.notice.kept]);

  return (
    <>
      <Tooltip open={recording || hinted} onOpenChange={setHinted}>
        <TooltipTrigger
          render={
            // ui-allow hand-frame: the kit's HotkeyInput records as soon as Tab reaches it and doesn't know the keys the app keeps; a list of them has to be passed by keyboard
            <Button
              ref={buttonRef}
              size="sm"
              variant="ghost"
              aria-label={`${name}: ${said}`}
              aria-pressed={recording}
              onClick={() => {
                if (!recording) update(recorderStart());
              }}
              onBlur={() => update(RECORDER_IDLE)}
              // The trigger would keep Escape for its hint, which is not a layer: it leaves Settings
              // (escape-leaves.ts), as from any other control.
              onKeyDown={(event) => {
                if (event.key === "Escape") event.preventBaseUIHandler();
              }}
              // Recording, it wears the focused field's ring: the next keys pressed land here.
              className={cn(
                // At rest there are only the keys, and the last ends where the row does.
                "-me-2.75 min-w-32 justify-end font-normal @max-xs:-ms-2.75 @max-xs:me-0 @max-xs:justify-start @max-md:min-w-20 @max-2xs:min-w-16",
                recording && "border-ring text-muted-foreground ring-3 ring-ring/30",
              )}
            />
          }
        >
          {content}
        </TooltipTrigger>
        <TooltipContent>{recordingHint ?? S.shortcuts.rebind}</TooltipContent>
      </Tooltip>
      <span role="status" className="sr-only">
        {recordingHint}
      </span>
    </>
  );
}
