/**
 * OSC 52, `<target>;<base64>`: a program's own copy reaches the system clipboard. tmux's copy mode
 * sends it on every copy, and Neovim over a remote connection.
 *
 * A program can't read the clipboard: its request, a `?` in place of the text, gets no answer,
 * because whatever a terminal answers reaches the shell as typed keys. Like any text that can't
 * be read, it leaves the clipboard as it was.
 */
export function copyFromProgram(data: string, copy: (text: string) => unknown): true {
  try {
    const bytes = Uint8Array.from(atob(data.split(";")[1] ?? ""), (c) => c.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text !== "") void copy(text);
  } catch {
    // Not base64, or not UTF-8.
  }
  return true;
}
