/**
 * The control on a Shortcuts settings row: a button showing the current chord (or "not set"),
 * which on activation records the next key combination pressed (lib/shortcuts/recording.ts).
 *
 * The button keeps one width in every state, and what recording has to say (how to cancel or
 * clear, or why a key was not taken) shows in the button's own tooltip, held open while it
 * records: nothing is added under the row, so the list never moves. The same words are a polite
 * status for a screen reader, which hears the button by its command and its keys.
 */
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { Button, Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";

import { S, ChordKbd, formatChord, currentPlatform } from "@prismshadow/penguin-web/internal";
import {
  KEEPS_RECORDING,
  startRecording,
  stopRecordingAt,
  useRecorderState,
} from "./lib/shortcuts/recording";
import { menuEntry } from "./lib/shortcuts/row-hint";
import type { Chord, CommandId } from "@prismshadow/penguin-web/internal";

export function ShortcutRecorder({
  ref: buttonRef,
  id,
  name,
  chord,
  onCommit,
}: {
  ref: RefObject<HTMLButtonElement | null>;
  id: CommandId;
  /** The command the keys run. */
  name: string;
  chord: Chord | null;
  /** A new chord, or null to unbind. */
  onCommit: (chord: Chord | null) => void;
}) {
  const state = useRecorderState(id, "row");
  const recording = state.phase === "recording";
  /** The tooltip as the pointer or the keyboard asks for it; recording holds it open. */
  const [hinted, setHinted] = useState(false);
  useEffect(() => () => stopRecordingAt(id, "row"), [id]);

  const platform = currentPlatform();
  let content: ReactNode;
  /** The same in words: what the button's name says after its command. */
  let said: string;
  if (state.phase === "recording") {
    said = state.preview !== null ? `${formatChord(state.preview, platform)}…` : S.shortcuts.record;
    content = state.preview !== null ? <ChordKbd chord={state.preview} /> : said;
  } else if (chord !== null) {
    said = formatChord(chord, platform);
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
          : S.shortcuts.kept(menuEntry(state.notice.kept));

  return (
    <>
      <Tooltip open={recording || hinted} onOpenChange={setHinted}>
        <TooltipTrigger
          render={
            <Button
              ref={buttonRef}
              size="sm"
              variant="ghost"
              aria-label={`${name}: ${said}`}
              aria-pressed={recording}
              {...(recording && { [KEEPS_RECORDING]: "" })}
              onClick={() => {
                if (!recording) startRecording(id, "row", onCommit);
              }}
              onBlur={() => stopRecordingAt(id, "row")}
              // The trigger would keep Escape for its hint, which is not a layer: it leaves Settings
              // (escape-leaves.ts), as from any other control.
              onKeyDown={(event) => {
                if (event.key === "Escape") event.preventBaseUIHandler();
              }}
              // Recording, it wears the focused field's ring: the next keys pressed land here.
              className={cn(
                // At rest there are only the keys, and the last ends where the row does.
                "-me-1.25 min-w-32 justify-end px-1 font-normal @max-xs:-ms-1.25 @max-xs:me-0 @max-xs:justify-start @max-md:min-w-20 @max-2xs:min-w-16",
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
