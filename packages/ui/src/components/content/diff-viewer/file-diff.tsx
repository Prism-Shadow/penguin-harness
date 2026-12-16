/**
 * One changed file in a list of them: a row with its path and line counts that opens into its diff
 * in place, so the folded rows are the overview. The list owns which rows are open, and whether
 * they read as one text or two.
 */
import { useState } from "react";
import type { Ref } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import { LineCountsLabel, PathLabel } from "../../chat/changes-card/changes-card";
import type { LineCounts } from "../../chat/changes-card/changes-card";
import { filesActionClass, filesToggleClass } from "../../files/files-frame/files-frame";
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

/** Opens or folds every file of the list at once. */
export function DiffFoldAll({
  anyOpen,
  onToggle,
  labels,
}: {
  anyOpen: boolean;
  onToggle: () => void;
  labels: { open: string; fold: string };
}) {
  const label = anyOpen ? labels.fold : labels.open;
  return (
    <button
      type="button"
      aria-label={label}
      data-tooltip={label}
      onClick={onToggle}
      className={filesActionClass}
    >
      <GlyphIcon
        d={anyOpen ? ICONS.chevronsDownUp : ICONS.chevronsUpDown}
        size={ICON_SIZE.iconButton}
      />
    </button>
  );
}

export type FileChangeKind = "added" | "modified" | "deleted" | "renamed";

/** The letter git and editors mark each kind with. */
const KIND: Record<FileChangeKind, readonly [letter: string, ink: string]> = {
  added: ["A", "text-tone-success-fg"],
  modified: ["M", "text-tone-attention-fg"],
  deleted: ["D", "text-tone-danger-fg"],
  renamed: ["R", "text-tone-done-fg"],
};

function KindLetter({ kind, label }: { kind: FileChangeKind; label: string }) {
  const [letter, ink] = KIND[kind];
  return (
    <span
      role="img"
      aria-label={label}
      data-tooltip={label}
      className={`w-3 shrink-0 text-center font-mono text-xs font-semibold ${ink}`}
    >
      {letter}
    </span>
  );
}

/** `src/old.ts → new.ts`: the old path faded, the new one without a directory it shares. */
function RenameLabel({ from, to }: { from: string; to: string }) {
  const slash = to.lastIndexOf("/");
  const same = from.slice(0, from.lastIndexOf("/") + 1) === to.slice(0, slash + 1);
  return (
    <span className="flex min-w-0 items-baseline gap-1.5 font-mono text-sm text-fg-subtle">
      <span className="min-w-0 truncate">{from}</span>→
      <PathLabel path={same ? to.slice(slash + 1) : to} />
    </span>
  );
}

export interface FileDiffProps {
  path: string;
  /** What a renamed file was called. */
  previousPath?: string | undefined;
  /** What happened to the file, marked with a letter before its path. One that is all new or gone
   *  has nothing to put beside it, so it always reads as one text. */
  kind: FileChangeKind;
  /** The kind in words, for the letter's tooltip. */
  kindLabel: string;
  counts: LineCounts;
  /** The file's unified hunks; empty when there are none to show. With no `note` either, the row
   *  does not open. */
  patch: string;
  /** What the hunks leave out, or why there are none, below them. */
  note?: string | undefined;
  mode: DiffMode;
  open: boolean;
  onToggle: () => void;
  ref?: Ref<HTMLElement>;
}

export function FileDiff({
  path,
  previousPath,
  kind,
  kindLabel,
  counts,
  patch,
  note,
  mode,
  open,
  onToggle,
  ref,
}: FileDiffProps) {
  const opens = patch !== "" || note !== undefined;
  const name = (
    <>
      <KindLetter kind={kind} label={kindLabel} />
      {previousPath === undefined ? (
        <PathLabel path={path} />
      ) : (
        <RenameLabel from={previousPath} to={path} />
      )}
    </>
  );
  return (
    <section ref={ref} className="border-b border-line-muted">
      <div
        data-wallpaper-pinned
        className="sticky top-0 z-sticky flex h-9 items-center gap-3 border-b border-line-muted bg-surface-muted pe-3"
      >
        <WallpaperBackdrop />
        {opens ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="flex h-full min-w-0 flex-1 items-center gap-2 ps-3 text-left"
          >
            <Chevron
              open={open}
              size={ICON_SIZE.chevronDense}
              className="shrink-0 text-fg-subtle"
            />
            {name}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2 ps-3">
            <Chevron open={false} size={ICON_SIZE.chevronDense} className="invisible shrink-0" />
            {name}
          </div>
        )}
        {counts.additions + counts.deletions > 0 && <LineCountsLabel counts={counts} />}
      </div>
      <Fold open={open && opens}>
        {() => (
          <>
            {patch !== "" && (
              <DiffViewer
                bare
                wrap
                patch={patch}
                mode={kind === "added" || kind === "deleted" ? "unified" : mode}
                language={languageForFileName(path)}
                plainHunks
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
