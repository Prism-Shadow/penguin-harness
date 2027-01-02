/**
 * The software update's one prompt, beside the account: a compact outlined button at the right of
 * the pinned sidebar's account row, and its icon twin above the collapsed rail's avatar. The app
 * renders either only while an update has something to do or something moving; idle, there is
 * nothing here at all.
 *
 * The pinned button says where the update stands in plain text (no pill, no dot), with the
 * package's Spinner leading it while something moves. The text is short so it fits beside a name
 * in the narrowest sidebar. It has no tooltip: its words already say the state and the dialog it
 * opens names the version, so a hover panel would only repeat them — and one hung off a button
 * at the sidebar's right edge ran past the window. The full sentence, with the version, is its
 * accessible name. The rail's square has no words at all, so there the sentence is also the
 * tooltip, on the rail's own side-hung panel; its glyph is the download arrow, or the spinner
 * while something moves.
 *
 * Neither control is ever disabled: every state opens the caller's update dialog, which says what
 * is happening even while nothing can be done.
 */
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { ICON_SIZE } from "../../../icon-scale";
import { Spinner } from "../../icons/spinner/spinner";
import { Tooltip } from "../../overlays/tooltip/tooltip";
import { railItemClass } from "../rail/rail";

export interface UpdateButtonProps {
  /** The short state text the pinned button shows ("Restart to update"). */
  text: string;
  /** The full sentence, with the version: the accessible name (and the rail square's tooltip). */
  sentence: string;
  /** Something is moving (a download, a restart): the spinner leads. */
  busy: boolean;
  /** What the spinner announces; the sentence already says it, so it stays hidden from the name. */
  busyLabel: string;
  onClick: () => void;
}

/** The pinned sidebar's button, set at the right of the account row. */
export function SidebarUpdateButton({
  text,
  sentence,
  busy,
  busyLabel,
  onClick,
}: UpdateButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={sentence}
      data-slot="update-button"
      className="inline-flex h-7 max-w-[60%] shrink-0 items-center gap-1 whitespace-nowrap rounded-control border border-line-emphasis bg-control px-2 text-xs font-medium text-fg transition-colors duration-150 hover:bg-control-hover"
    >
      {busy && (
        <span aria-hidden className="flex shrink-0">
          <Spinner size="sm" label={busyLabel} />
        </span>
      )}
      <span className="min-w-0 truncate">{text}</span>
    </button>
  );
}

/** The collapsed rail's square, above the avatar. */
export function RailUpdateButton({
  sentence,
  busy,
  busyLabel,
  onClick,
}: Omit<UpdateButtonProps, "text">) {
  return (
    <Tooltip label={sentence} className="shrink-0">
      <button
        type="button"
        onClick={onClick}
        aria-label={sentence}
        data-slot="update-button"
        className={railItemClass()}
      >
        {busy ? (
          <span aria-hidden className="flex">
            <Spinner size="md" label={busyLabel} />
          </span>
        ) : (
          <GlyphIcon d={ICONS.download} size={ICON_SIZE.sectionMark} />
        )}
      </button>
    </Tooltip>
  );
}
