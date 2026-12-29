/**
 * A Markdown document with an outline (none under two headings) and a find. The first Escape closes
 * the find, the second the sheet.
 */
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import {
  Button,
  FindBar,
  FindBarControls,
  FindBarInput,
  Markdown,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  useFind,
} from "@prismshadow/penguin-kit";
import { SearchIcon, TableOfContentsIcon } from "lucide-react";
import { S, useReaderFind } from "@prismshadow/penguin-web/internal";

/** A heading of the text on screen, for the outline. */
interface Heading {
  el: HTMLElement;
  text: string;
  depth: number;
}

/** The reader's state: its text, the find over it, and the outline of its headings. */
interface Reader {
  box: RefObject<HTMLDivElement | null>;
  findOpen: boolean;
  setFindOpen: (open: boolean) => void;
  find: ReturnType<typeof useFind>;
  headings: Heading[];
  findShortcut: string | null;
  isFindKey: (event: KeyboardEvent) => boolean;
}

/**
 * A Markdown document to read, on the kit: an outline of its headings (h1–h4, read from the
 * rendered text; none with fewer than two) and an in-page find over it. The find opens from its
 * button and from the user's `find.open` binding while the focus is inside the text; Escape closes
 * it and goes no further, so the first Escape closes the find and the second the sheet. A reader
 * whose text changes (another file opened) closes its find. The host draws the controls
 * (`ReaderControls`) in its own title row.
 */
export function useReader(text: string | null): Reader {
  const box = useRef<HTMLDivElement>(null);
  const [findOpen, setFindOpen] = useState(false);
  const find = useFind(box, { open: findOpen });
  const [headings, setHeadings] = useState<Heading[]>([]);
  const { isFindKey, findShortcut } = useReaderFind();
  useEffect(() => {
    setFindOpen(false);
    const el = box.current;
    if (el === null || text === null) {
      setHeadings([]);
      return;
    }
    setHeadings(
      [...el.querySelectorAll<HTMLElement>("h1, h2, h3, h4")].map((h) => ({
        el: h,
        text: h.textContent?.trim() ?? "",
        depth: Number(h.tagName.slice(1)),
      })),
    );
  }, [text]);
  return { box, findOpen, setFindOpen, find, headings, findShortcut, isFindKey };
}

/**
 * The reader's controls for the host's title row: the outline (a popover of the headings; a row
 * brings its heading to the top) and the find — its button, or the open bar in its place.
 */
export function ReaderControls({ reader }: { reader: Reader }) {
  const [outlineOpen, setOutlineOpen] = useState(false);
  const findName =
    reader.findShortcut !== null
      ? `${S.find.inDocument} (${reader.findShortcut})`
      : S.find.inDocument;
  return (
    <div className="flex items-center gap-1">
      {reader.headings.length >= 2 && (
        <Popover open={outlineOpen} onOpenChange={setOutlineOpen}>
          <Tooltip>
            <TooltipTrigger
              render={
                <PopoverTrigger
                  render={<Button variant="ghost" size="icon-sm" aria-label={S.find.outline} />}
                />
              }
            >
              <TableOfContentsIcon />
            </TooltipTrigger>
            <TooltipContent>{S.find.outline}</TooltipContent>
          </Tooltip>
          <PopoverContent align="end" className="max-h-80 w-64 gap-0 overflow-y-auto p-1">
            <nav aria-label={S.find.outline} className="flex flex-col">
              {reader.headings.map((heading, i) => (
                <Button
                  key={i}
                  variant="ghost"
                  size="sm"
                  align="start"
                  style={{ paddingInlineStart: `${0.5 + (heading.depth - 1) * 0.75}rem` }}
                  onClick={() => {
                    heading.el.scrollIntoView({ block: "start" });
                    setOutlineOpen(false);
                  }}
                >
                  {heading.text}
                </Button>
              ))}
            </nav>
          </PopoverContent>
        </Popover>
      )}
      {reader.findOpen ? (
        <FindBar
          {...reader.find}
          onClose={() => reader.setFindOpen(false)}
          className="w-56 min-w-0 shrink"
        >
          <FindBarInput autoFocus placeholder={S.find.documentPlaceholder} />
          <FindBarControls />
        </FindBar>
      ) : (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={findName}
                onClick={() => reader.setFindOpen(true)}
              />
            }
          >
            <SearchIcon />
          </TooltipTrigger>
          <TooltipContent>{findName}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

/** The reader's text: Markdown that takes the find key while the focus is in it. */
export function ReaderText({
  reader,
  text,
  className,
}: {
  reader: Reader;
  text: string;
  className?: string;
}) {
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (reader.isFindKey(event.nativeEvent)) {
      event.preventDefault();
      reader.setFindOpen(true);
    }
  };
  return (
    <div
      ref={reader.box}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={cn("min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <Markdown size="sm">{text}</Markdown>
    </div>
  );
}
