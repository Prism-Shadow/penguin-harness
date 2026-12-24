/**
 * The Markdown reader's controls, drawn by the host in its own title row on the kit: the outline
 * button (a menu of the file's headings) while the outline is folded, the find button while the
 * find is closed (`ReaderTools`), and the open find bar that takes the path's place
 * (`ReaderFindBar`). A bar whose controls keep fixed places takes the two apart instead: the
 * outline among what comes and goes with the view (`ReaderOutline`), the find in a slot that is
 * always there (`ReaderFind`). The state behind them is the reader's (`useMarkdownReader`); nothing here
 * keeps any of its own.
 */
import { useMemo, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  DocumentReader,
  type DocumentReaderProps,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FindBar,
  FindBarClose,
  FindBarControls,
  FindBarInput,
  FindBarNext,
  FindBarPrevious,
  InputGroupText,
  cn,
} from "@prismshadow/penguin-kit";
import { ListTreeIcon, SearchIcon } from "lucide-react";
import { useUiStrings, type MarkdownReaderState } from "@prismshadow/penguin-ui";

import { documentGrammar, renderDocumentFence } from "@prismshadow/penguin-web/internal";
import { FilesAction, FilesMenuAction, FilesToggle } from "./frame";

/** An outline row's indent, by heading depth. */
const INDENT: Record<number, string> = { 0: "", 1: "ps-3", 2: "ps-6", 3: "ps-9" };

export function ReaderTools({ reader }: { reader: MarkdownReaderState }) {
  const t = useUiStrings().reader;
  if (!reader.attached) return null;
  const outline = reader.hasOutline && !reader.rail;
  if (!outline && reader.findOpen) return null;
  return (
    <span className="flex shrink-0 items-center gap-1">
      {outline && (
        <DropdownMenu open={reader.outlineOpen} onOpenChange={reader.setOutlineOpen}>
          <FilesMenuAction label={t.outline} trigger={DropdownMenuTrigger} fits>
            <ListTreeIcon />
          </FilesMenuAction>
          <DropdownMenuContent align="end" className="max-h-[60vh] w-64">
            {reader.outline.map((entry, index) => (
              <DropdownMenuItem
                key={index}
                aria-current={index === reader.active ? "location" : undefined}
                onSelect={() => reader.goTo(index)}
                className={cn(index === reader.active && "font-medium")}
              >
                <span className={cn("min-w-0 truncate", INDENT[entry.depth])}>{entry.text}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {!reader.findOpen && (
        <FilesAction
          label={t.find}
          hint={reader.findShortcut === null ? t.find : `${t.find} (${reader.findShortcut})`}
          onClick={reader.openFind}
        >
          <SearchIcon />
        </FilesAction>
      )}
    </span>
  );
}

/**
 * The outline menu alone, for a bar that keeps its find in a fixed slot of its own
 * (`ReaderFind`): it is there only while a rendered Markdown file has an outline folded away, so
 * the host puts it among the actions that come and go with the view. `expected`: that file is about
 * to be drawn, and is known to have one.
 */
export function ReaderOutline({
  reader,
  expected = false,
}: {
  reader: MarkdownReaderState;
  expected?: boolean;
}) {
  const t = useUiStrings().reader;
  if (!expected && (!reader.attached || !reader.hasOutline || reader.rail)) return null;
  return (
    <DropdownMenu open={reader.outlineOpen} onOpenChange={reader.setOutlineOpen}>
      <FilesMenuAction label={t.outline} trigger={DropdownMenuTrigger} fits>
        <ListTreeIcon />
      </FilesMenuAction>
      <DropdownMenuContent align="end" className="max-h-[60vh] w-64">
        {reader.outline.map((entry, index) => (
          <DropdownMenuItem
            key={index}
            aria-current={index === reader.active ? "location" : undefined}
            onSelect={() => reader.goTo(index)}
            className={cn(index === reader.active && "font-medium")}
          >
            <span className={cn("min-w-0 truncate", INDENT[entry.depth])}>{entry.text}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The find as a fixed slot of the bar: one toggle that stays where it is whatever the view. It is
 * pressed while the find bar is open (pressing it again closes it), and disabled where there is no
 * rendered text to search (the source view, the editor), so the controls beside it never move.
 * `expected`: the text is about to be drawn, and a find opened now is there with it.
 */
export function ReaderFind({
  reader,
  expected = false,
  className,
}: {
  reader: MarkdownReaderState;
  expected?: boolean;
  className?: string;
}) {
  const t = useUiStrings().reader;
  const open = reader.attached && reader.findOpen;
  return (
    <FilesToggle
      label={t.find}
      hint={reader.findShortcut === null ? t.find : `${t.find} (${reader.findShortcut})`}
      pressed={open}
      disabled={!reader.attached && !expected}
      className={className}
      onPressedChange={(next) => (next ? reader.openFind() : reader.closeFind())}
    >
      <SearchIcon />
    </FilesToggle>
  );
}

/**
 * The open find bar, for the host's title row in place of its path. It keeps its own keys: the
 * find shortcut selects the query again, Escape closes the find and goes no further.
 */
export function ReaderFindBar({
  reader,
  className,
}: {
  reader: MarkdownReaderState;
  className?: string;
}) {
  const t = useUiStrings().reader;
  if (!reader.findShown) return null;
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.nativeEvent.isComposing) return;
    if (reader.isFindKey(e.nativeEvent)) {
      e.preventDefault();
      reader.openFind();
    }
  };
  return (
    <FindBar
      className={cn("h-7 min-w-0", className)}
      query={reader.query}
      onQueryChange={reader.setQuery}
      // The reader counts and steps on its own; the bar only needs to know whether there is a
      // hit to step to.
      index={0}
      count={reader.canStep ? 1 : 0}
      onNext={() => reader.step(1)}
      onPrevious={() => reader.step(-1)}
      onClose={reader.closeFind}
      onKeyDown={onKeyDown}
    >
      <FindBarInput
        ref={reader.wiring.input}
        placeholder={t.findPlaceholder}
        aria-label={t.findPlaceholder}
      />
      <FindBarControls>
        {reader.counter !== "" && (
          <InputGroupText className="tabular-nums" role="status">
            {reader.counter}
          </InputGroupText>
        )}
        <FindBarPrevious aria-label={t.previousMatch} />
        <FindBarNext aria-label={t.nextMatch} />
        <FindBarClose aria-label={t.closeFind} />
      </FindBarControls>
    </FindBar>
  );
}

/** Keep workspace links and images supplied by the caller. The kit owns table scrolling. */
const readerElements = {
  div: ({
    node: _node,
    className,
    children,
    ...props
  }: React.ComponentProps<"div"> & { node?: unknown }) =>
    className === "md-table" ? (
      <>{children}</>
    ) : (
      <div {...props} className={className}>
        {children}
      </div>
    ),
};

export function FileDocument({ components, ...props }: Omit<DocumentReaderProps, "outlineLabel">) {
  const elements = useMemo(() => ({ ...readerElements, ...components }), [components]);
  return (
    <DocumentReader
      {...props}
      outlineLabel={useUiStrings().reader.outline}
      components={elements}
      pipeline={documentGrammar}
      renderFence={renderDocumentFence}
    />
  );
}
