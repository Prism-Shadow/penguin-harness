/**
 * The speaker an app's row or tab wears, as a browser tab does: a speaker while the app sounds, a
 * crossed speaker while it is muted — shown the whole time it is muted, silent or not. A click
 * mutes or unmutes; the caller holds the state. The glyph says the state, so the label — the
 * accessible name and the hint — says what a click does ("Mute app", "Unmute app").
 *
 * It stands just before the close button at the end of the row or tab and takes that button's
 * box and ink, so the two sit in one line: a list row's (`row`, the row's action glyph in a 24px
 * box) or a dock tab's (`tab`, a row mark in a 20px box, 24px under a finger). Flat like them: no
 * box at rest or on hover, the ink deepens instead.
 */
import { ICON_SIZE } from "../../../icon-scale";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { ROW_ACTION_GLYPH } from "../session-row/session-row";

/** What the app is doing: sounding, or muted. */
export type AudioState = "playing" | "muted";

/** Where it stands: a list row's end, or a dock tab's. */
export type AudioToggleSize = "row" | "tab";

export interface AudioToggleProps {
  state: AudioState;
  /** What a click does, in the reader's language: the accessible name and the hint. */
  label: string;
  onToggle: () => void;
  size?: AudioToggleSize;
  /** A finger is the pointer: the tab's box grows as its close button's does. */
  coarse?: boolean;
}

/** The close button's box beside it: a row's grows under a finger by itself, a tab's by `coarse`. */
const BOX: Record<AudioToggleSize, string> = { row: "size-6 pointer-coarse:size-8", tab: "size-5" };
const GLYPH: Record<AudioToggleSize, number> = { row: ROW_ACTION_GLYPH, tab: ICON_SIZE.rowMark };

export function AudioToggle({
  state,
  label,
  onToggle,
  size = "row",
  coarse = false,
}: AudioToggleProps) {
  return (
    <button
      type="button"
      data-audio={state}
      aria-label={label}
      data-tooltip={label}
      onClick={(event) => {
        // A tab's or a row's own click opens what it names; this one only mutes.
        event.stopPropagation();
        onToggle();
      }}
      className={`flex ${size === "tab" && coarse ? "size-6" : BOX[size]} shrink-0 items-center justify-center rounded-sm text-fg-subtle transition-colors duration-150 hover:text-fg`}
    >
      <GlyphIcon d={state === "muted" ? ICONS.speakerMuted : ICONS.speaker} size={GLYPH[size]} />
    </button>
  );
}
