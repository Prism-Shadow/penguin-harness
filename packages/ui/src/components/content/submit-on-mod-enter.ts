import type { KeyboardEvent } from "react";

/**
 * Mod+Enter in a textarea fills the form, as Enter does in a one-line box; a bare Enter stays a
 * new line, and an Enter that ends an input method's composition stays the input method's.
 */
export function submitOnModEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
  if (event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}
