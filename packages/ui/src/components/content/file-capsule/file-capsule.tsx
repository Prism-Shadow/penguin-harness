/**
 * A file or a folder named in running text, as a capsule: a glyph and a short name, the whole path
 * on hover. What a click does is the caller's (open a preview, copy the path), and so are the
 * words that say it.
 */
import type { ReactNode } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";

export interface FileCapsuleProps {
  /** The leading glyph, a 24×24 line path. */
  glyph: string;
  /** What the capsule reads: the file's name, or the label the writer gave it. */
  children: ReactNode;
  /** The tooltip: the whole path, and what a click does. */
  hint: string;
  /** The accessible name. */
  label: string;
  onClick: () => void;
}

export function FileCapsule({ glyph, children, hint, label, onClick }: FileCapsuleProps) {
  return (
    <button
      type="button"
      data-tooltip={hint}
      data-tooltip-extra
      aria-label={label}
      onClick={onClick}
      // Baseline-aligned on the label, so the capsule sits on the sentence's line; the glyph
      // centres itself instead of dragging the baseline down to its own bottom edge.
      className="inline-flex max-w-full items-baseline gap-1 rounded bg-fill-neutral px-1 text-fg transition-colors duration-150 hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg-subtle/40"
    >
      <GlyphIcon d={glyph} size={ICON_SIZE.inlineGlyph} className="self-center text-fg-subtle" />
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}
