/**
 * What a paste brings, by where the copy was made (lib/paste-files.ts):
 * - Given a csv and a pdf copied in Finder, both files; its icon and the names' text are no extra.
 * - Given a picture and a csv copied together, both, also when the picture is itself called
 *   image.png, and also on a system that puts no names beside the files.
 * - Given the names as whole paths, they still name the files.
 * - Given a picture copied in a browser, or a screenshot, the picture.
 * - Given cells from Excel or a passage from Word, the text, not the drawing of it beside them.
 * - Given a picture copied in Word, the picture.
 * - Given a folder, or a file that cannot be read, it is refused and what is beside it still comes.
 * - Given plain text, text.
 */
import { describe, expect, it } from "vitest";
import { readPaste, type PasteSource } from "../src/lib/paste-files";

const CSV = new File(["a,b"], "sales.csv", { type: "text/csv" });
const PDF = new File(["%PDF"], "contract.pdf", { type: "application/pdf" });
const PHOTO = new File(["x"], "beach.jpg", { type: "image/jpeg" });
/** Pixels on the clipboard, as every browser hands them over. */
const DRAWN = new File(["x"], "image.png", { type: "image/png" });

const clipboard = (
  files: readonly (File | null | { folder: string })[],
  data: Record<string, string> = {},
): PasteSource => ({
  items: [
    ...Object.keys(data).map(() => ({ kind: "string", getAsFile: () => null })),
    ...files.map((f) =>
      f !== null && "folder" in f
        ? {
            kind: "file",
            getAsFile: () => new File([], f.folder),
            webkitGetAsEntry: () => ({ isDirectory: true, name: f.folder }),
          }
        : { kind: "file", getAsFile: () => f, webkitGetAsEntry: () => null },
    ),
  ],
  getData: (type) => data[type] ?? "",
});
const names = (source: PasteSource) => {
  const paste = readPaste(source);
  return paste.kind === "files" ? paste.files.map((f) => f.name) : paste.kind;
};

const EXCEL = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style>td{color:red}</style>
<!--[if gte mso 9]><xml><x:Name>Sheet1</x:Name></xml><![endif]--></head><body>
<table><!--StartFragment--><tr><td>North</td><td>120</td></tr><!--EndFragment--></table></body></html>`;
const PICTURE_ONLY = `<html><head><meta charset="utf-8"><title>Beach</title></head><body>
<!--StartFragment--><img src="https://example.com/beach.jpg" alt="Beach"/>&nbsp;<!--EndFragment--></body></html>`;

describe("files copied in a file manager", () => {
  it("come whole, without the icon beside them", () => {
    expect(names(clipboard([CSV, PDF], { "text/plain": "sales.csv\rcontract.pdf" }))).toEqual([
      "sales.csv",
      "contract.pdf",
    ]);
    expect(names(clipboard([DRAWN, CSV], { "text/plain": "sales.csv" }))).toEqual(["sales.csv"]);
  });

  it("keep a picture among them, one called image.png too, with or without names beside them", () => {
    expect(names(clipboard([PHOTO, CSV], { "text/plain": "beach.jpg\nsales.csv" }))).toEqual([
      "beach.jpg",
      "sales.csv",
    ]);
    expect(
      names(clipboard([DRAWN, CSV], { "text/plain": "/Users/me/image.png\n/Users/me/sales.csv" })),
    ).toEqual(["image.png", "sales.csv"]);
    expect(names(clipboard([DRAWN, CSV]))).toEqual(["image.png", "sales.csv"]);
    expect(names(clipboard([DRAWN], { "text/plain": "image.png" }))).toEqual(["image.png"]);
  });
});

describe("a picture", () => {
  it("copied in a browser, in Word or as a screenshot comes as the picture", () => {
    expect(names(clipboard([DRAWN], { "text/html": PICTURE_ONLY }))).toEqual(["image.png"]);
    expect(names(clipboard([DRAWN], { "text/html": PICTURE_ONLY, "text/plain": " \n" }))).toEqual([
      "image.png",
    ]);
    expect(names(clipboard([DRAWN]))).toEqual(["image.png"]);
  });
});

describe("words", () => {
  it("copied with a drawing of them come as text", () => {
    expect(names(clipboard([DRAWN], { "text/plain": "North\t120", "text/html": EXCEL }))).toBe(
      "text",
    );
  });

  it("alone come as text", () => {
    expect(names(clipboard([], { "text/plain": "hello" }))).toBe("text");
  });
});

describe("what cannot be attached", () => {
  it("is refused by name, and the files beside it still come", () => {
    expect(readPaste(clipboard([{ folder: "Reports" }, CSV]))).toEqual({
      kind: "files",
      files: [CSV],
      refused: ["Reports"],
    });
    expect(readPaste(clipboard([null]))).toEqual({ kind: "files", files: [], refused: [""] });
  });
});
