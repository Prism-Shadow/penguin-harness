/**
 * What a create dialog held when it was closed while its request ran, and the request was then
 * refused, by the dialog and the place it creates in. The dialog's next opening takes it, and a
 * sign-in drops all of them: they are the words of whoever was here before.
 */
const kept = new Map<string, unknown>();

export function keepDraft(place: string, draft: unknown): void {
  kept.set(place, draft);
}

export function keptDraft<T>(place: string): T | undefined {
  return kept.get(place) as T | undefined;
}

export function dropKeptDraft(place: string): void {
  kept.delete(place);
}

export function dropKeptDrafts(): void {
  kept.clear();
}
