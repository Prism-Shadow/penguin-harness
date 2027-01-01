/** What a step names word for word: commands, the buttons to press, and the texts to type. */
export interface StepPart {
  text: string;
  /**
   * `code`: between backticks. `button`: short enough to be the words on a control. `quote`: a text,
   * with its marks.
   */
  is?: "code" | "button" | "quote";
}

/** Longer than this it is something to type. In columns: a Chinese character takes two. */
const BUTTON_COLUMNS = 26;

const columns = (text: string) =>
  [...text].reduce((sum, letter) => sum + (letter > "\u2e80" ? 2 : 1), 0);

/** A sentence is something to type or to read, however short. */
const SENTENCE = /[。！？.!?]$/;

/** Splits a text at its backticks alone. */
export function codeParts(text: string): StepPart[] {
  return text
    .split(/`([^`]+)`/)
    .map((part, at): StepPart => (at % 2 === 1 ? { text: part, is: "code" } : { text: part }))
    .filter((part) => part.text !== "");
}

/** Splits a step at its backticks and quotation marks: 「」 in Chinese, "" or \u201c\u201d in English. */
export const stepParts = (step: string): StepPart[] =>
  codeParts(step).flatMap((part) => (part.is === "code" ? [part] : quotedParts(part.text)));

function quotedParts(step: string): StepPart[] {
  const parts: StepPart[] = [];
  let from = 0;
  for (const match of step.matchAll(/「([^」]+)」|\u201c([^\u201d]+)\u201d|"([^"]+)"/g)) {
    const words = (match[1] ?? match[2] ?? match[3])!;
    if (match.index > from) parts.push({ text: step.slice(from, match.index) });
    parts.push(
      columns(words) <= BUTTON_COLUMNS && !SENTENCE.test(words)
        ? { text: words, is: "button" }
        : { text: match[0], is: "quote" },
    );
    from = match.index + match[0].length;
  }
  if (from < step.length) parts.push({ text: step.slice(from) });
  return parts;
}
