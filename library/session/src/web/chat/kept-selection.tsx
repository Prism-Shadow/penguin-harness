/**
 * A selection that reaches over rows of a transcript which are not mounted.
 *
 * As the row that a selection starts or ends in goes, the browser moves that end to the gap it leaves.
 * So both ends are kept here as the row and the place in its text. The page's selection gets an end
 * back once its row is there again, and a copy is read by what is kept.
 *
 * Rows that are missing for that are drawn beside the transcript, read, and taken away. The transcript
 * itself is only read here: its rows, their heights and the scroll position are nobody's business but
 * its own (transcript-rows.tsx).
 */
import {
  Component,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { toast } from "@prismshadow/penguin-kit";
import {
  S,
  canCopyLater,
  inEditable,
  writeClipboardLater,
} from "@prismshadow/penguin-web/internal";

/** Raised on a reply by what is about to read its whole text from the page. */
export const REPLY_READ = "penguin:reply-read";
/** More rows than these are drawn for a copy a few a frame: at once they would hold the page up. */
const AT_ONCE_ROWS = 120;
const STEP_ROWS = 6;

interface Row {
  key: string;
}
type Rows = readonly Row[];

/** An end of the selection: where the page has it, and in a row also how many characters into it. */
interface End {
  node: Node;
  offset: number;
  row?: { key: string; chars: number };
}

interface Kept {
  anchor: End;
  focus: End;
}

/** An end by the list: the row's place in it, -1 above all rows and the list's length below them. */
interface Place {
  at: number;
  end: End;
}

/** A selection over rows of which some are not mounted. */
interface Reach {
  from: Place;
  to: Place;
  missing: string[];
}

const keyOf = (el: Element) => (el as HTMLElement).dataset.streamBlock;
const rowsIn = (parent: Element) =>
  new Map(
    [...parent.children].flatMap((el) => {
      const key = keyOf(el);
      return key === undefined ? [] : [[key, el] as const];
    }),
  );

function rowWith(content: Element, node: Node): Element | null {
  let el: Node | null = node;
  while (el !== null && el.parentNode !== content) el = el.parentNode;
  return el instanceof Element && keyOf(el) !== undefined ? el : null;
}

/** An end of the page's selection as it is kept: in its row, or where the page has it outside of them. */
function endAt(content: Element, node: Node, offset: number, was: End | undefined): End {
  if (was?.node === node && was.offset === offset) return was;
  const row = rowWith(content, node);
  if (row === null) {
    // The gap that its row has left.
    const isGap = was?.row !== undefined && content.contains(node);
    return isGap ? { node, offset, row: was.row } : { node, offset };
  }
  const before = document.createRange();
  before.setStart(row, 0);
  before.setEnd(node, offset);
  return { node, offset, row: { key: keyOf(row)!, chars: before.toString().length } };
}

/**
 * What was kept, the way round the page has it: the browser takes either end for the one that stays,
 * with Shift on a Mac by which is farther, and at times with no press at all. A gap says nothing, as
 * both ends can be in the same one.
 */
function facing(content: Element, kept: Kept, selection: Selection): Kept {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  const { anchor, focus } = kept;
  const isAt = (end: End, node: Node | null, offset: number) =>
    node !== content && end.node === node && end.offset === offset;
  const isTurned = isAt(focus, anchorNode, anchorOffset) || isAt(anchor, focusNode, focusOffset);
  const isSame = isAt(anchor, anchorNode, anchorOffset) || isAt(focus, focusNode, focusOffset);
  return isTurned && !isSame ? { anchor: focus, focus: anchor } : kept;
}

/**
 * The kept end that a selection holds on to as it is drawn out. Where the row of that one is gone the
 * browser begins at some text near the gap, above the pointer for one that is above the mounted rows.
 */
function heldEnd(content: Element, selection: Selection, was: Kept, list: Rows): End | undefined {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  if (was.anchor.node === anchorNode && was.anchor.offset === anchorOffset) return was.anchor;
  const rows = rowsIn(content);
  const top = list.findIndex(({ key }) => rows.has(key));
  const range = document.createRange();
  range.setStart(anchorNode!, anchorOffset);
  const isAbove = range.comparePoint(focusNode!, focusOffset) > 0;
  return [was.anchor, was.focus].find(({ row }) => {
    if (row === undefined || rows.has(row.key)) return false;
    const at = list.findIndex(({ key }) => key === row.key);
    return at >= 0 && at < top === isAbove;
  });
}

/** Where `end` is in its row `el`, which may have been mounted anew since. */
function pointIn(el: Element, { node, offset, row }: End): [Node, number] {
  if (el.contains(node)) return [node, offset];
  let left = row?.chars ?? 0;
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let last: Node | null = null;
  while (texts.nextNode()) {
    last = texts.currentNode;
    const { length } = last as Text;
    if (left <= length) return [last, left];
    left -= length;
  }
  return last === null ? [el, 0] : [last, (last as Text).length];
}

/** The text of `range` as the page's selection gives it, which stays as it is. */
function textOf(range: Range): string {
  const selection = document.getSelection()!;
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  selection.setBaseAndExtent(
    range.startContainer,
    range.startOffset,
    range.endContainer,
    range.endOffset,
  );
  const text = selection.toString();
  if (anchorNode === null || focusNode === null) selection.removeAllRanges();
  else selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
  return text;
}

/** One text after the other: each row starts on a line of its own. */
const joined = (parts: readonly string[]) =>
  parts
    .filter((part) => part !== "")
    .reduce((all, part) => (all === "" || all.endsWith("\n") ? all : `${all}\n`) + part, "");

const READERS = new WeakMap<Element, () => string | null>();

/** The text of the page's selection, with what of it is in rows of the transcript that aren't mounted. */
export const selectedText = (scroller: Element): string =>
  READERS.get(scroller)?.() ?? document.getSelection()?.toString() ?? "";

/**
 * Runs `run` before a commit changes the page. A busy page is told of a selection only after the row
 * it begins in has gone. A class for its snapshot, which React takes in time.
 */
class BeforeCommit extends Component<{ run: () => void }> {
  override getSnapshotBeforeUpdate(): null {
    this.props.run();
    return null;
  }

  override componentDidUpdate(): void {}

  override render(): null {
    return null;
  }
}

/** Keeps the selection of the transcript in `scrollRef`. What it returns goes beside the rows. */
export function useKeptSelection<T extends Row>(
  scrollRef: RefObject<HTMLElement | null>,
  blocks: readonly T[],
  draw: (row: T) => ReactNode,
): ReactNode {
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const kept = useRef<Kept | null>(null);
  const [aside, setAside] = useState<{ host: Element; keys: ReadonlySet<string> } | null>(null);
  const asideRef = useRef<HTMLDivElement>(null);

  /** A press without Shift begins another selection: nothing that was kept goes into it. */
  const isNew = useRef(false);
  /** Takes the selection as the page has it. */
  const note = useCallback(() => {
    const content = scrollRef.current?.firstElementChild;
    const selection = document.getSelection();
    if (
      !content ||
      !selection?.anchorNode ||
      !selection.focusNode ||
      !selection.getRangeAt(0).intersectsNode(content)
    ) {
      kept.current = null;
      return;
    }
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    const was = kept.current && facing(content, kept.current, selection);
    if (
      was?.anchor.node === anchorNode &&
      was.anchor.offset === anchorOffset &&
      was.focus.node === focusNode &&
      was.focus.offset === focusOffset
    )
      return;
    const isDrawn = !isNew.current && !selection.isCollapsed;
    isNew.current = false;
    const held = was && isDrawn ? heldEnd(content, selection, was, blocksRef.current) : undefined;
    kept.current = {
      anchor: held
        ? { ...held, node: anchorNode, offset: anchorOffset }
        : endAt(content, anchorNode, anchorOffset, was?.anchor),
      focus: endAt(content, focusNode, focusOffset, was?.focus),
    };
  }, [scrollRef]);

  // Rows have come or gone: an end that was left in their gap goes back into its row.
  useLayoutEffect(() => {
    const content = scrollRef.current?.firstElementChild;
    if (!content || kept.current === null) return;
    const selection = document.getSelection();
    if (!selection?.anchorNode || !selection.focusNode) return;
    const rows = [...content.children];
    const first = rows.findIndex((el) => keyOf(el) !== undefined);
    const last = rows.findLastIndex((el) => keyOf(el) !== undefined);
    const back = (node: Node, offset: number, end: End): [Node, number] => {
      if (end.row === undefined) return [node, offset];
      const { key } = end.row;
      const at = rowWith(content, node);
      const isKept = node === end.node && offset === end.offset;
      if (at !== null && (keyOf(at) === key || !isKept)) return [node, offset];
      if (!content.contains(node)) return [node, offset];
      const el = rows.find((row) => keyOf(row) === key);
      if (el !== undefined) return pointIn(el, end);
      const place = blocksRef.current.findIndex((row) => row.key === key);
      const top = blocksRef.current.findIndex((row) => row.key === keyOf(rows[first]!));
      return place < 0 ? [node, offset] : [content, place < top ? first : last + 1];
    };
    if (first < 0) return;
    const { anchor, focus } = facing(content, kept.current, selection);
    const [a, aOffset] = back(selection.anchorNode, selection.anchorOffset, anchor);
    const [f, fOffset] = back(selection.focusNode, selection.focusOffset, focus);
    if (
      a !== selection.anchorNode ||
      aOffset !== selection.anchorOffset ||
      f !== selection.focusNode ||
      fOffset !== selection.focusOffset
    )
      selection.setBaseAndExtent(a, aOffset, f, fOffset);
  });

  /** The kept ends in the order of the page, where a row between them is not mounted. */
  const reach = useCallback((): Reach | null => {
    const content = scrollRef.current?.firstElementChild;
    if (!content || kept.current === null) return null;
    const list = blocksRef.current;
    const all = document.createRange();
    all.selectNode(content);
    const placeOf = (end: End): Place => {
      if (end.row !== undefined)
        return { end, at: list.findIndex((row) => row.key === end.row!.key) };
      return { end, at: all.comparePoint(end.node, end.offset) < 0 ? -1 : list.length };
    };
    const [a, b] = [placeOf(kept.current.anchor), placeOf(kept.current.focus)];
    if ([a, b].some(({ at, end }) => at < 0 && end.row !== undefined)) return null;
    const by = a.at - b.at || (a.end.row?.chars ?? 0) - (b.end.row?.chars ?? 0);
    if (by === 0) return null;
    const [from, to] = by < 0 ? [a, b] : [b, a];
    const rows = rowsIn(content);
    const missing = list
      .slice(Math.max(0, from.at), to.at + 1)
      .flatMap(({ key }) => (rows.has(key) ? [] : [key]));
    return missing.length === 0 ? null : { from, to, missing };
  }, [scrollRef]);

  /** What is selected, row by row in runs: the text of those that are there, null for the missing ones. */
  const parts = useCallback(
    ({ from, to }: Reach) => {
      const content = scrollRef.current!.firstElementChild!;
      const list = blocksRef.current.slice();
      const read = (keys: readonly string[], rows: ReadonlyMap<string, Element>) => {
        const [first, last] = [rows.get(keys[0]!), rows.get(keys.at(-1)!)];
        if (!first || !last) throw new Error("A selected row is not there to be read.");
        const range = document.createRange();
        range.setStartBefore(first);
        range.setEndAfter(last);
        if (keys[0] === list[from.at]?.key) range.setStart(...pointIn(first, from.end));
        if (keys.at(-1) === list[to.at]?.key) range.setEnd(...pointIn(last, to.end));
        return textOf(range);
      };
      const outside = (set: (range: Range) => void) => {
        const range = document.createRange();
        set(range);
        return textOf(range);
      };
      // A selection can begin in the header, and end in what follows the transcript.
      const above =
        from.at < 0
          ? outside((range) => {
              range.setStart(from.end.node, from.end.offset);
              range.setEndBefore(content);
            })
          : "";
      const below =
        to.at === list.length
          ? outside((range) => {
              range.setStartAfter(content);
              range.setEnd(to.end.node, to.end.offset);
            })
          : "";
      const rows = rowsIn(content);
      /** Rows that follow one another, there or not. */
      const runs: { keys: string[]; text: string | null }[] = [];
      for (const { key } of list.slice(Math.max(0, from.at), to.at + 1)) {
        const isThere = rows.has(key);
        const run = runs.at(-1);
        if (run && (run.text === null) !== isThere) run.keys.push(key);
        else runs.push({ keys: [key], text: isThere ? "" : null });
      }
      for (const run of runs) if (run.text !== null) run.text = read(run.keys, rows);
      return {
        runs,
        read,
        whole: () => joined([above, ...runs.map((run) => run.text ?? ""), below]),
      };
    },
    [scrollRef],
  );
  /** Draws the rows of `keys` beside the transcript for `read`. They are gone when this returns. */
  const withAside = useCallback(
    (keys: readonly string[], read: (rows: ReadonlyMap<string, Element>) => string) => {
      const host = scrollRef.current?.parentElement;
      // One that was left stays drawn for a while, and hidden text reads as none.
      if (!host?.checkVisibility({ visibilityProperty: true }))
        throw new Error("The conversation was left.");
      flushSync(() => setAside({ host, keys: new Set(keys) }));
      try {
        // A long reply may be drawn in part.
        for (const part of asideRef.current!.querySelectorAll('[data-slot="markdown"]'))
          part.dispatchEvent(new Event(REPLY_READ));
        return read(rowsIn(asideRef.current!));
      } finally {
        flushSync(() => setAside(null));
      }
    },
    [scrollRef],
  );

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const onPress = ({ shiftKey }: PointerEvent) => {
      isNew.current = !shiftKey;
    };
    // The page tells of what a press selected some time after it: a key may be there before.
    const onKey = () => {
      note();
      isNew.current = false;
    };
    /** The whole text at once, or null where the page's own selection has it. */
    const readNow = () => {
      note();
      const picked = reach();
      if (picked === null) return null;
      const { runs, read, whole } = parts(picked);
      for (const run of runs) run.text ??= withAside(run.keys, (rows) => read(run.keys, rows));
      return whole();
    };
    const readInSteps = async (picked: Reach, signal: AbortSignal) => {
      const { runs, read, whole } = parts(picked);
      for (const run of runs) {
        if (run.text !== null) continue;
        const texts: string[] = [];
        for (let i = 0; i < run.keys.length; i += STEP_ROWS) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          signal.throwIfAborted();
          const keys = run.keys.slice(i, i + STEP_ROWS);
          texts.push(withAside(keys, (rows) => read(keys, rows)));
        }
        run.text = joined(texts);
      }
      return whole();
    };
    const onCopy = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData) return;
      if (event.target instanceof Node && inEditable(event.target)) return;
      note();
      const picked = reach();
      if (picked === null) return;
      if (picked.missing.length <= AT_ONCE_ROWS || !canCopyLater()) {
        event.clipboardData.setData("text/plain", readNow()!);
        event.preventDefault();
        return;
      }
      event.preventDefault();
      const id = toast.loading(S.common.copying);
      void writeClipboardLater((signal) => readInSteps(picked, signal)).then((ok) => {
        // Something else was copied meanwhile.
        if (ok === null) toast.dismiss(id);
        else if (ok) toast.success(S.common.copied, { id });
        else toast.error(S.common.copyFailed, { id });
      });
    };
    // Text that is dragged out; a picture or a link that is dragged is not the selection.
    const onDragStart = ({ target, dataTransfer }: DragEvent) => {
      const text = target instanceof Text && dataTransfer ? readNow() : null;
      if (text === null) return;
      dataTransfer!.clearData();
      dataTransfer!.setData("text/plain", text);
    };
    READERS.set(scroller, readNow);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("selectionchange", note);
    window.addEventListener("copy", onCopy, true);
    window.addEventListener("dragstart", onDragStart, true);
    return () => {
      READERS.delete(scroller);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("selectionchange", note);
      window.removeEventListener("copy", onCopy, true);
      window.removeEventListener("dragstart", onDragStart, true);
    };
  }, [scrollRef, note, reach, parts, withAside]);

  return (
    <>
      <BeforeCommit run={note} />
      {aside !== null &&
        createPortal(
          // Laid out, or its text could not be read, in no room: nothing of the page moves for it.
          <div
            ref={asideRef}
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-0 overflow-clip contain-strict"
          >
            {blocks.filter((row) => aside.keys.has(row.key)).map(draw)}
          </div>,
          aside.host,
        )}
    </>
  );
}
