/**
 * A file or a folder named in running text: the icon of its type and a short name, the whole path
 * on hover. It is drawn as a link, with no box, since a filled box beside it in the same
 * sentence is inline code, which does nothing when clicked. What a click does is the caller's
 * (open a preview, copy the path), and so are the words that say it.
 */
import type { ReactNode } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import { FileTypeIcon } from "../../icons/file-type-icon/file-type-icon";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";

export interface FileCapsuleProps {
  /** The file's path, or its name alone: its type picks the icon. */
  path: string;
  /** A glyph in place of the type's icon, a 24×24 line path: a folder's, a "copied" mark. */
  glyph?: string;
  /** What the capsule reads: the file's name, or the label the writer gave it. */
  children: ReactNode;
  /** The tooltip: the whole path, and what a click does. */
  hint: string;
  /** The accessible name. */
  label: string;
  onClick: () => void;
}

export function FileCapsule({ path, glyph, children, hint, label, onClick }: FileCapsuleProps) {
  return (
    <button
      type="button"
      data-tooltip={hint}
      data-tooltip-extra
      aria-label={label}
      onClick={onClick}
      // Baseline-aligned on the label, so the capsule sits on the sentence's line; the glyph
      // centres itself instead of dragging the baseline down to its own bottom edge.
      className="group/file inline-flex max-w-full items-baseline gap-1 rounded-sm text-link transition-colors duration-150 hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg-subtle/40"
    >
      {glyph === undefined ? (
        <FileTypeIcon path={path} size={ICON_SIZE.rowLead} className="self-center" />
      ) : (
        <GlyphIcon d={glyph} size={ICON_SIZE.rowLead} className="self-center" />
      )}
      <span className="min-w-0 truncate underline decoration-current/30 underline-offset-2 group-hover/file:decoration-current">
        {children}
      </span>
    </button>
  );
}
