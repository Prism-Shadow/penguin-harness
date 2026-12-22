/**
 * What a paste into the message box brings: the files the person copied, or their text, never both
 * and never an extra. A clipboard holds one copy in several forms, and which of them is the copy
 * depends on where it was made:
 *
 *   - Files copied in Finder or another file manager: the files, their names as text, and on some
 *     systems the first one's icon as a picture. The files are the copy.
 *   - A picture copied in a browser: the picture, and an `<img>` naming its address. The picture is
 *     the copy.
 *   - Cells copied in Excel, or a passage in Word: the text, the same as HTML, and a drawing of it
 *     as a picture. The text is the copy.
 *   - A screenshot: the picture alone.
 *
 * So a picture the clipboard drew (it has no name of its own: browsers call it `image.png`) counts
 * only where nothing says it stands for something else. Pure and DOM-free, like file-drop.ts, whose
 * `splitDroppedFiles` then sorts the files as it does a drop's.
 */

/** The slice of a paste event's `DataTransfer` this reads; the DOM's satisfies it. */
export interface PasteSource {
  readonly items: Iterable<{
    readonly kind: string;
    getAsFile(): File | null;
    webkitGetAsEntry?(): { readonly isDirectory: boolean; readonly name: string } | null;
  }>;
  getData(type: string): string;
}

export type Paste =
  /** Text, or nothing: the text box takes it its own way. */
  | { readonly kind: "text" }
  | {
      readonly kind: "files";
      readonly files: readonly File[];
      /** Folders among them, by name, and "" for each file that cannot be read: none is attached. */
      readonly refused: readonly string[];
    };

/** A picture the clipboard holds as pixels, under the name every browser gives those. */
const isDrawnPicture = (file: File): boolean =>
  file.type === "image/png" && file.name === "image.png";

/**
 * Whether the text beside files names a drawn picture as one of them: a file manager lists the
 * names one per line (whole paths, on some systems), and an icon is not in the list.
 */
function listsPicture(text: string): boolean {
  return text.split(/[\r\n]+/).some((line) => /^(.*[/\\])?image\.png$/.test(line.trim()));
}

/** Whether HTML from the clipboard has words in it, and is not only a picture's `<img>`. */
function htmlHasText(html: string): boolean {
  return /\S/.test(
    html
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(style|script|title|xml)\b[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<[^>]*>|&nbsp;|&#160;/gi, " "),
  );
}

export function readPaste(source: PasteSource): Paste {
  const files: File[] = [];
  const refused: string[] = [];
  for (const item of source.items) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry?.() ?? null;
    const file = item.getAsFile();
    if (entry?.isDirectory === true) refused.push(entry.name);
    else if (file === null) refused.push("");
    else files.push(file);
  }
  if (files.length === 0 && refused.length === 0) return { kind: "text" };

  const text = source.getData("text/plain");
  const copied = files.filter((file) => !isDrawnPicture(file));
  if (copied.length === 0 && refused.length === 0) {
    const written = text.trim() !== "" && htmlHasText(source.getData("text/html"));
    return written ? { kind: "text" } : { kind: "files", files, refused };
  }
  // Beside real files a drawn picture is an icon, unless the names say someone did copy a file
  // called image.png; a system that gives no names gives no icon either.
  const icon = text.trim() !== "" && !listsPicture(text);
  return { kind: "files", files: icon ? copied : files, refused };
}
