/**
 * Composes a user draft with an optional fixed instruction tail separated by one blank line.
 */
export function composeAiPrompt(draft: string, tail?: string): string {
  const body = draft.trim();
  const fixed = tail?.trim() ?? "";
  if (fixed === "") return body;
  if (body === "") return fixed;
  return `${body}\n\n${fixed}`;
}
