/**
 * A reply as text a person reads when nobody draws its interface: a terminal, a chat app, copy,
 * read aloud, or a page whose plugin is not running (PRFC-0060).
 *
 * The host knows no language of blocks. What it knows is a shape: outside code, a tag that starts
 * a line and is named with a capital letter (`<Name …>`, `</Name>`). Nobody draws it here, so the
 * tag is left out and the text inside it stays; the stored reply never changes. What a tag carried
 * in its attributes is not shown, and the caller learns so.
 *
 * Free of Node and of the kernel: the Web App runs it too.
 */

/** Takes a reply as it arrives and gives what can be shown now; `end` gives what was held back. */
export interface PlainTextStream {
  push(delta: string): string;
  end(): string;
}

/**
 * The stream of a converter that reads the whole text so far. With `done` false the converter
 * leaves out the end of the text for as long as what comes next could make it read differently.
 */
export function plainTextStream(convert: (text: string, done: boolean) => string): PlainTextStream {
  let text = "";
  let given = 0;
  const next = (done: boolean): string => {
    const out = convert(text, done).slice(given);
    given += out.length;
    return out;
  };
  return {
    push(delta) {
      text += delta;
      return next(false);
    },
    end: () => next(true),
  };
}

export interface UndrawnReply {
  text: string;
  /** Something the model wrote is not in `text`: a tag that carried attributes was left out. */
  incomplete: boolean;
}

const TAG = /^<(\/?)([A-Z][A-Za-z0-9]*)(?=[\s/>]|$)/;
/** The end of a text that may still become a tag at the start of a line. */
const TAG_BEGINNING = /^(?:<\/?(?:[A-Z][A-Za-z0-9]*)?)?$/;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
/** Whether a reply can hold a tag at all: the cheap answer for nearly every reply. */
const ANY_TAG = /^[ \t]*<\/?(?:[A-Z]|$)/m;

/**
 * Where the tag that starts at `from` ends, just past its `>`; quotes and braces may hold one.
 * -1: the text ends first. -2: it is no tag, since a blank line comes before its end.
 */
function tagEnd(text: string, from: number): number {
  let quote = "";
  let depth = 0;
  for (let i = from; i < text.length; i += 1) {
    const c = text[i]!;
    if (c === "\n" && /^\n[ \t]*\n/.test(text.slice(i, i + 200))) return -2;
    if (quote !== "") {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (c === ">" && depth <= 0) return i + 1;
  }
  return -1;
}

/** The reply without the tags nobody draws. `done` false: more of it is coming (`plainTextStream`). */
export function withoutUndrawnTags(source: string, done = true): UndrawnReply {
  if (!ANY_TAG.test(source)) return { text: source, incomplete: false };
  let text = "";
  let incomplete = false;
  let changed = false;
  let fence: string | null = null;
  /** The open blocks; `indent` is what the first line of text inside one was moved in by. */
  const open: { name: string; indent?: number }[] = [];
  /** Text that continues a paragraph across a tag would join it: a tag parts them. */
  const part = (): void => {
    if (text === "" || text.endsWith("\n\n")) return;
    text += text.endsWith("\n") ? "\n" : "\n\n";
  };

  let at = 0;
  while (at < source.length) {
    let from = at;
    while (source[from] === " " || source[from] === "\t") from += 1;
    let lead = source.slice(at, from);
    let tags = false;
    if (fence === null) {
      for (;;) {
        const tag = TAG.exec(source.slice(from, from + 200));
        if (tag === null) break;
        const end = tagEnd(source, from + tag[0].length);
        if (end === -1 && !done) return { text, incomplete };
        if (end < 0) break;
        const [, closing, name] = tag as unknown as [string, string, string];
        if (closing === "/") {
          const i = open.findLastIndex((block) => block.name === name);
          if (i >= 0) open.length = i;
        } else {
          const attributes = source.slice(from + tag[0].length, end - 1).trim();
          if (attributes !== "" && attributes !== "/") incomplete = true;
          if (!attributes.endsWith("/")) open.push({ name: name! });
        }
        tags = true;
        from = end;
        while (source[from] === " " || source[from] === "\t") from += 1;
      }
    }
    const lineEnd = source.indexOf("\n", from);
    let line = source.slice(from, lineEnd < 0 ? undefined : lineEnd);
    const last = lineEnd < 0;
    if (last && !done && (fence === null ? TAG_BEGINNING.test(line) : line === "")) {
      return { text, incomplete };
    }
    at = last ? source.length : lineEnd + 1;

    if (tags) {
      part();
      lead = "";
      changed = true;
    }
    // Lines left empty by their tags do not pile up.
    if (changed && fence === null && line === "" && (text === "" || text.endsWith("\n\n")))
      continue;
    const block = open.at(-1);
    if (block !== undefined && !tags && line !== "") {
      block.indent ??= lead.length;
      lead = lead.slice(Math.min(lead.length, block.indent));
    }
    const mark = FENCE.exec(line);
    if (fence !== null) {
      if (mark !== null && mark[1]!.startsWith(fence) && mark[2]!.trim() === "") fence = null;
    } else if (mark !== null && !(mark[1]![0] === "`" && mark[2]!.includes("`"))) {
      fence = mark[1]!;
    } else if (open.length > 0) {
      line = line.replace(/<\/([A-Z][A-Za-z0-9]*)\s*>/g, (written, name: string) => {
        const i = open.findLastIndex((b) => b.name === name);
        if (i < 0) return written;
        open.length = i;
        return "";
      });
      if (last && !done) line = line.replace(/<(?:\/[A-Za-z0-9]*\s*)?$/, "");
    }
    text += lead + line + (last ? "" : "\n");
  }
  return { text, incomplete };
}
