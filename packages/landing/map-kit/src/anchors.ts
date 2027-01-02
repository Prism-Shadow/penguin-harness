/** The sections of a Markdown file, by the anchors GitHub gives them. */

/** The words of a heading as they are read: without the marks of code, links and emphasis. */
function wordsOf(heading: string): string {
  // What is code or behind a backslash stays as it is, so it is put aside first.
  const kept: string[] = [];
  const keep = (text: string) => `\uE000${kept.push(text) - 1}\uE001`;
  return heading
    .replace(/(`+)(.+?)\1(?!`)/g, (_, _marks, code: string) => keep(code.trim()))
    .replace(/\\([!-/:-@[-`{-~])/g, (_, letter: string) => keep(letter))
    .replace(/!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])/g, "")
    .replace(/\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/(?<![\p{L}\p{N}])(_{1,3})(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{N}])/gu, "$2")
    .replace(/\uE000(\d+)\uE001/g, (_, at: string) => kept[Number(at)]!);
}

const anchorOf = (heading: string): string =>
  wordsOf(heading)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, "")
    .replace(/\s/g, "-");

/** The headings, without the lines of code blocks that begin with `#`. */
function headingsOf(text: string): string[] {
  const headings: string[] = [];
  let fence = "";
  let before = "";
  for (const line of text.split(/\r?\n/)) {
    const [, marks = ""] = /^ {0,3}(`{3,}|~{3,})/.exec(line) ?? [];
    if (fence !== "") {
      if (marks.startsWith(fence) && line.trim() === marks) fence = "";
      continue;
    }
    fence = marks;
    const [, words] = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line) ?? [];
    if (words) headings.push(words);
    else if (before.trim() !== "" && /^ {0,3}(?:=+|-{2,})[ \t]*$/.test(line)) headings.push(before);
    before = marks || words ? "" : line;
  }
  return headings;
}

/** Of all headings, and the ids written in HTML. A heading that comes again has a number. */
export function anchorsOf(text: string): Set<string> {
  const anchors = new Set(
    [...text.matchAll(/<[a-z][^>]*\s(?:id|name)=["']([^"']+)["']/gi)].map(([, id]) =>
      id!.toLowerCase(),
    ),
  );
  const seen = new Map<string, number>();
  for (const heading of headingsOf(text)) {
    const anchor = anchorOf(heading);
    const before = seen.get(anchor) ?? 0;
    seen.set(anchor, before + 1);
    anchors.add(before === 0 ? anchor : `${anchor}-${before}`);
  }
  return anchors;
}
