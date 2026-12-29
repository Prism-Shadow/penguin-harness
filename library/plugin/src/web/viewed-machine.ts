/**
 * The machine picked in the header while the picker still offers it, else this server: a pick that
 * outlived its machine would hold the page with no way back.
 */
export function viewedMachine(
  picked: string | null,
  choices: readonly string[],
  selfId: string | undefined,
): string | undefined {
  return picked !== null && choices.includes(picked) ? picked : selfId;
}
