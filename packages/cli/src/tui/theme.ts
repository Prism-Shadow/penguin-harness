/**
 * The terminal's own sixteen colours, so a light and a dark terminal both keep their contrast and
 * nothing has to be asked or set. `NO_COLOR` leaves bold and reverse video.
 */
import type { EditorTheme, MarkdownTheme, SelectListTheme } from "@earendil-works/pi-tui";

type Style = (text: string) => string;
const sgr =
  (on: number, off: number, colour = true): Style =>
  (text) =>
    colour && process.env.NO_COLOR ? text : `\x1b[${on}m${text}\x1b[${off}m`;

export const bold = sgr(1, 22, false);
export const reverse = sgr(7, 27, false);
export const dim = sgr(2, 22);
export const red = sgr(31, 39);
export const green = sgr(32, 39);
export const yellow = sgr(33, 39);
export const cyan = sgr(36, 39);

export const selectTheme: SelectListTheme = {
  selectedPrefix: cyan,
  selectedText: bold,
  description: dim,
  scrollInfo: dim,
  noMatch: dim,
};
export const editorTheme: EditorTheme = { borderColor: dim, selectList: selectTheme };
export const markdownTheme: MarkdownTheme = {
  heading: bold,
  link: cyan,
  linkUrl: dim,
  code: cyan,
  codeBlock: (s) => s,
  codeBlockBorder: dim,
  quote: dim,
  quoteBorder: dim,
  hr: dim,
  listBullet: cyan,
  bold,
  italic: sgr(3, 23, false),
  strikethrough: sgr(9, 29, false),
  underline: sgr(4, 24, false),
};
