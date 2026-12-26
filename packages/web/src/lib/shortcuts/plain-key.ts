/**
 * Whether a key writes into whatever takes text: a character, a deletion, a line break, or a step
 * of an IME composition. A modifier on its own and a shortcut do not. It reads the modifiers here
 * because this folder is where the platform's modifier mapping is allowed to be read.
 */
export function writesText(
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "isComposing">,
): boolean {
  if (e.isComposing || e.key === "Process") return true;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return [...e.key].length === 1 || ["Backspace", "Delete", "Enter"].includes(e.key);
}
