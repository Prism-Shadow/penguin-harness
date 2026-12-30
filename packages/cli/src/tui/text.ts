/** Text from a model, a tool or the server, made safe for the screen. */

// Escape sequences: strings (OSC, DCS, SOS, PM, APC), CSI, and the short ones. A string without
// its end hides nothing: only its start is taken out.
const SEQUENCES =
  /(?:\u001b[\]PX^_]|[\u0090\u0098\u009d-\u009f])[^\n\u0007\u001b\u0090\u0098\u009c-\u009f]*(?:\u0007|\u009c|\u001b\\)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]?|\u001b[ -/]*[0-~]?/g;
const CONTROLS =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
// Controls, and what has no width or moves the text around it: zero-width, bidi and tag characters.
const UNSEEN = /[^\P{Cc}\n]|[\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu;

/** Output to read: what would steer the terminal, or reorder the text, is taken out. */
export function clean(text: string): string {
  return text
    .replace(SEQUENCES, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    .replace(CONTROLS, "");
}

/** The same for a field of one line. A line break in it would push the lines below out of place. */
export const cleanLine = (text: string): string => breaksOut(clean(text));

/** A call to approve: nothing is taken out, a character that can't be seen stands there as its code. */
export function spellOut(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\t/g, "  ")
    .replace(UNSEEN, (c) => {
      const code = c.codePointAt(0)!.toString(16);
      return code.length > 4 ? `\\u{${code}}` : `\\u${code.padStart(4, "0")}`;
    });
}

/** The same for a name in it. */
export const spellOutLine = (text: string): string => breaksOut(spellOut(text));

const breaksOut = (text: string): string => text.replaceAll("\n", "\\u000a");
