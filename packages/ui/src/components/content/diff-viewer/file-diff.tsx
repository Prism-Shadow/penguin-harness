/**
 * One changed file in a list of them: a row with its path and line counts that opens into its diff
 * in place, so the folded rows are the overview. The list owns which rows are open, and whether
 * they read as one text or two.
 */
import { useState } from "react";
import type { ReactNode, Ref } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import { LineCountsLabel, PathLabel } from "../../chat/changes-card/changes-card";
import type { LineCounts } from "../../chat/changes-card/changes-card";
import { filesToggleClass } from "../../files/files-frame/files-frame";
import { Chevron } from "../../icons/chevron/chevron";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { Fold } from "../../layout/fold/fold";
import { WallpaperBackdrop } from "../../shell/app-shell/wallpaper";
import { languageForFileName } from "../code-block/code-languages";
import { DiffViewer } from "./diff-viewer";
import type { DiffMode } from "./diff-viewer";

const MODE_KEY = "penguin.changes.split";

/** One text or two, as it was left: this browser's choice, wherever changed files are listed. */
export function useDiffMode(): [DiffMode, (next: DiffMode) => void] {
  const [mode, setMode] = useState<DiffMode>(() => {
    try {
      return localStorage.getItem(MODE_KEY) === "1" ? "split" : "unified";
    } catch {
      return "unified";
    }
  });
  const choose = (next: DiffMode) => {
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next === "split" ? "1" : "0");
    } catch {
      // Without storage the choice lasts as long as the list.
    }
  };
  return [mode, choose];
}

export function DiffModeToggle({
  mode,
  onChange,
  label,
}: {
  mode: DiffMode;
  onChange: (next: DiffMode) => void;
  /** Names the side-by-side layout, which the pressed button is. */
  label: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={mode === "split"}
      aria-label={label}
      data-tooltip={label}
      onClick={() => onChange(mode === "split" ? "unified" : "split")}
      className={filesToggleClass(mode === "split")}
    >
      <GlyphIcon d={ICONS.columns} size={ICON_SIZE.iconButton} />
    </button>
  );
}

export interface FileDiffProps {
  path: string;
  counts: LineCounts;
  /** The file's unified hunks; empty when there are none to show. */
  patch: string;
  /** What the hunks leave out, or why there are none, below them. */
  note?: string | undefined;
  mode: DiffMode;
  /** All new, or gone: there is nothing to put beside it, so it always reads as one text. */
  oneSided?: boolean;
  gapLabel: (hidden: number) => string;
  open: boolean;
  onToggle: () => void;
  /** What happened to the file, after its path: a `Pill`. */
  mark?: ReactNode;
  ref?: Ref<HTMLElement>;
}

export function FileDiff({
  path,
  counts,
  patch,
  note,
  mode,
  oneSided = false,
  gapLabel,
  open,
  onToggle,
  mark,
  ref,
}: FileDiffProps) {
  return (
    <section ref={ref} className="border-b border-line-muted">
      <div
        data-wallpaper-pinned
        className="sticky top-0 z-sticky flex h-9 items-center gap-3 border-b border-line-muted bg-surface-muted pe-3"
      >
        <WallpaperBackdrop />
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex h-full min-w-0 flex-1 items-center gap-2 ps-3 text-left"
        >
          <Chevron open={open} size={ICON_SIZE.chevronDense} className="shrink-0 text-fg-subtle" />
          <PathLabel path={path} />
          {mark}
        </button>
        <LineCountsLabel counts={counts} />
      </div>
      <Fold open={open}>
        {() => (
          <>
            {patch !== "" && (
              <DiffViewer
                bare
                wrap
                patch={patch}
                mode={oneSided ? "unified" : mode}
                language={languageForFileName(path)}
                gapLabel={gapLabel}
                label={path}
              />
            )}
            {note !== undefined && <p className="px-3 py-3 text-xs text-fg-muted">{note}</p>}
          </>
        )}
      </Fold>
    </section>
  );
}
