/** The rows of a transcript the selection reaches over, mounted or not. */

/** What takes the text of a selection out of the page. */
export const READS = ["copy", "cut", "dragstart", "contextmenu"] as const;
/** Raised on a reply by what is about to read its whole text from the page. */
export const REPLY_READ = "penguin:reply-read";
/** How many rows a long copy has mounted for it at a time. */
const STEP_ROWS = 6;

type Rows = readonly { key: string }[];

const keyOf = (el: Element) => (el as HTMLElement).dataset.streamBlock;

/**
 * The first row at `el` or after it, or the last one there or before it. A spacer stands for the rows
 * between its neighbours.
 */
function rowBeside(el: Element | null, step: 1 | -1, list: Rows): number {
  const placeOf = (key: string) => {
    const at = list.findIndex((row) => row.key === key);
    return at < 0 ? none : at;
  };
  const [next, back] =
    step === 1
      ? (["nextElementSibling", "previousElementSibling"] as const)
      : (["previousElementSibling", "nextElementSibling"] as const);
  const none = step === 1 ? list.length : -1;
  for (let it = el; it !== null; it = it[next]) {
    const key = keyOf(it);
    if (key !== undefined) return placeOf(key);
    if (!(it as HTMLElement).hasAttribute("data-stream-spacer")) continue;
    const beside = it[back] === null ? undefined : keyOf(it[back]);
    if (beside !== undefined) return placeOf(beside) + step;
    return step === 1 ? 0 : list.length - 1;
  }
  return none;
}

const childWith = (content: Element, node: Node | null): Element | null => {
  let el = node;
  while (el !== null && el.parentNode !== content) el = el.parentNode;
  return el as Element | null;
};

/**
 * The rows of `list` the page's selection reaches over, from `start` up to `end`. A caret, which a
 * press with Shift goes on from, is in one. Null where it is in none of them.
 */
export function pickedRows(content: Element, list: Rows): { start: number; end: number } | null {
  const selection = document.getSelection();
  if (selection === null || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(content)) return null;
  const { startContainer, startOffset, endContainer, endOffset } = range;
  const { childNodes } = content;
  const from = range.comparePoint(content, 0) === 0;
  const to = range.comparePoint(content, childNodes.length) === 0;
  const first =
    startContainer === content ? childNodes[startOffset] : childWith(content, startContainer);
  const last =
    endContainer === content ? childNodes[endOffset - 1] : childWith(content, endContainer);
  const start = from ? 0 : rowBeside((first as Element | undefined) ?? null, 1, list);
  const end = to ? list.length : rowBeside((last as Element | undefined) ?? null, -1, list) + 1;
  return start < end ? { start, end } : null;
}

/** The key of the row the keyboard is in. */
export function focusedRow(content: Element): string | undefined {
  const row = childWith(content, document.activeElement);
  return row === null ? undefined : keyOf(row);
}

/** What of each row is in `picked`, or all of it, as copying it gives it. The page's selection stays as it is. */
function wordsPicked(rows: readonly Element[], picked: Range | null): string[] {
  const selection = document.getSelection();
  if (selection === null) return rows.map(() => "");
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  const words = rows.map((row) => {
    const part = document.createRange();
    part.selectNodeContents(row);
    if (picked && picked.compareBoundaryPoints(Range.START_TO_START, part) > 0)
      part.setStart(picked.startContainer, picked.startOffset);
    if (picked && picked.compareBoundaryPoints(Range.END_TO_END, part) < 0)
      part.setEnd(picked.endContainer, picked.endOffset);
    selection.setBaseAndExtent(
      part.startContainer,
      part.startOffset,
      part.endContainer,
      part.endOffset,
    );
    return selection.toString();
  });
  if (anchorNode !== null && focusNode !== null)
    selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
  return words;
}

/**
 * The text of a selection over the rows `keys`, of which `missing` are not mounted: those are, a few at
 * a time, by `mount`. Fails where the conversation was left meanwhile: a part is not the whole.
 */
export async function wordsInSteps(
  content: Element,
  keys: readonly string[],
  missing: readonly string[],
  mount: (keys: readonly string[]) => Promise<void>,
): Promise<string> {
  const words = new Map<string, string>();
  const read = (wanted: ReadonlySet<string>, picked: Range | null) => {
    const rows = [...content.children].filter((el) => wanted.has(keyOf(el) ?? ""));
    wordsPicked(rows, picked).forEach((part, i) => {
      words.set(keyOf(rows[i]!)!, part.replace(/\n+$/, ""));
    });
    if (rows.length < wanted.size) throw new Error("Some rows are not there to be read.");
  };
  const later = new Set(missing);
  const range = document.getSelection()!.getRangeAt(0).cloneRange();
  read(new Set(keys.filter((key) => !later.has(key))), range);
  for (let i = 0; i < missing.length; i += STEP_ROWS) {
    const next = missing.slice(i, i + STEP_ROWS);
    await mount(next);
    read(new Set(next), null);
  }
  return keys.map((key) => words.get(key)).join("\n");
}
