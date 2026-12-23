/**
 * OSC 52: a program's own copy reaches the system clipboard — what tmux's copy mode does on
 * every copy, and what makes a selection inside tmux land where a person expects it.
 *
 * A program can copy; it can't read the clipboard. A request to read it gets no answer at all, not
 * even an empty one: whatever a terminal answers reaches the shell as typed keys.
 */
import type { ClipboardAddon, IBase64, IClipboardProvider } from "@xterm/addon-clipboard";
import type { IDisposable, ITerminalAddon } from "@xterm/xterm";

/**
 * What the addon's constructor takes. Its typings leave the decoder out, and a provider given
 * first, as they say, is taken for it: no copy arrives then, and one to "c" empties the clipboard.
 */
type Addon = new (decoder: IBase64 | undefined, provider: IClipboardProvider) => ITerminalAddon;

export function programCopies(
  addon: typeof ClipboardAddon,
  copy: (text: string) => Promise<unknown>,
): ITerminalAddon {
  const copies = new (addon as unknown as Addon)(undefined, {
    readText: () => "",
    writeText: async (_selection, text) => {
      // The addon hands over an empty text for one it cannot read.
      if (text !== "") await copy(text);
    },
  });
  let requests: IDisposable | undefined;
  return {
    activate(terminal) {
      copies.activate(terminal);
      // Registered last and so asked first: the addon never sees a request.
      requests = terminal.parser.registerOscHandler(52, (data) => data.split(";")[1] === "?");
    },
    dispose() {
      requests?.dispose();
      copies.dispose();
    },
  };
}
