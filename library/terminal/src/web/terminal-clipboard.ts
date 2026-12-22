/**
 * OSC 52: a program's own copy reaches the system clipboard — what tmux's copy mode does on
 * every copy, and what makes a selection inside tmux land where a person expects it.
 *
 * WRITE only. The addon's default provider also answers a program's request to READ the
 * clipboard, and terminal output is not something to hand the clipboard's contents to.
 */
import type { ClipboardAddon, IBase64, IClipboardProvider } from "@xterm/addon-clipboard";
import type { ITerminalAddon } from "@xterm/xterm";

/**
 * What the addon's constructor takes. Its typings leave the decoder out, and a provider given
 * first, as they say, is taken for it: no copy arrives then, and one to "c" empties the clipboard.
 */
type Addon = new (decoder: IBase64 | undefined, provider: IClipboardProvider) => ITerminalAddon;

export function programCopies(
  addon: typeof ClipboardAddon,
  copy: (text: string) => Promise<unknown>,
): ITerminalAddon {
  const provider: IClipboardProvider = {
    readText: () => Promise.resolve(""),
    writeText: async (_selection, text) => {
      // The addon hands over an empty text for one it cannot read.
      if (text !== "") await copy(text);
    },
  };
  return new (addon as unknown as Addon)(undefined, provider);
}
