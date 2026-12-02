/**
 * Validation and normalization for user-supplied `/compact [focus]` instructions across SDK, HTTP,
 * CLI, and Web surfaces.
 */

export const MAX_COMPACTION_FOCUS_LENGTH = 4000;

export class CompactionFocusError extends Error {
  readonly code = "invalid_compaction_focus";
  constructor(message: string) {
    super(message);
    this.name = "CompactionFocusError";
  }
}

/**
 * Validates and trims optional `focus` input:
 * - `undefined` or whitespace-only string normalizes to `undefined`.
 * - Non-string values or strings exceeding 4,000 UTF-16 code units after trimming throw
 *   {@link CompactionFocusError}.
 */
export function validateCompactFocusInput(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") {
    throw new CompactionFocusError("Compaction focus must be a string.");
  }
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  if (trimmed.length > MAX_COMPACTION_FOCUS_LENGTH) {
    throw new CompactionFocusError(
      `Compaction focus exceeds maximum length of ${MAX_COMPACTION_FOCUS_LENGTH} characters.`,
    );
  }
  return trimmed;
}
