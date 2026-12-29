/** The palette's list without rows. */
import { useEffect, useState } from "react";
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { SearchIcon } from "kubai-icons-react/line";
import { LineIcon } from "../ui/group-list";
import { S } from "../../lib/strings";
import type { PaletteTab } from "../../lib/palette/palette-types";
import { HEADING_REM, LIST_PAD_REM } from "../../lib/palette/palette-view";

/** How long the list may stand empty before a line in it says that the search goes on. */
const SEARCHING_DELAY_MS = 300;

/** Stands where the first find will, in a row's own measures: the find takes its place. */
function StillSearching({ below, rowRem }: { below: number; rowRem: number }) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), SEARCHING_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!long) return null;
  return (
    <p
      data-palette-searching=""
      className="mx-2 flex items-center gap-3 px-2.5 text-sm text-muted-foreground"
      style={{ marginTop: `${LIST_PAD_REM + below}rem`, height: `${rowRem}rem` }}
    >
      <span className="flex size-5 shrink-0 items-center justify-center">
        {/* The panel's one live region says it to a screen reader. */}
        <Spinner role="presentation" aria-label={undefined} aria-hidden />
      </span>
      {S.commandPalette.searching}
    </p>
  );
}

/** No rows: still searching, a search that failed, nothing recent, in this tab, or anywhere. */
export function PaletteEmpty({
  pending,
  headed,
  rowRem,
  recent,
  tab,
  onSearchAll,
  onRetry,
}: {
  pending: boolean;
  /** The first group comes with a heading. */
  headed: boolean;
  rowRem: number;
  recent: boolean;
  tab: PaletteTab;
  /** Leads on from a tab without finds. */
  onSearchAll: (() => void) | undefined;
  /** Asks again for what could not be asked for. */
  onRetry: (() => void) | undefined;
}) {
  // "Nothing found" is said once every source has answered, never before the rows one still finds.
  if (pending) return <StillSearching below={headed ? HEADING_REM : 0} rowRem={rowRem} />;
  const words = S.commandPalette;
  const [title, hint] =
    onRetry !== undefined
      ? [words.unfinished, words.unfinishedHint]
      : recent
        ? [words.noRecents, words.noRecentsHint]
        : onSearchAll !== undefined
          ? [words.noResultsInTab(words.tabs[tab]), words.noResultsInTabHint]
          : [words.noResults, words.noResultsHint];
  const [label, act] =
    onRetry !== undefined ? [words.searchAgain, onRetry] : [words.searchAll, onSearchAll];
  return (
    <Empty className="h-full gap-3 py-0">
      <EmptyHeader className="gap-3">
        <EmptyMedia variant="icon">
          <LineIcon icon={SearchIcon} box={20} />
        </EmptyMedia>
        <EmptyTitle className="text-sm">{title}</EmptyTitle>
        <EmptyDescription className="max-w-md text-xs break-keep">{hint}</EmptyDescription>
      </EmptyHeader>
      {act !== undefined && (
        <Button variant="outline" size="sm" touch tabIndex={-1} onClick={act}>
          {label}
        </Button>
      )}
    </Empty>
  );
}
