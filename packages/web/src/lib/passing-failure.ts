/**
 * Whether a failed read says nothing about the thing that was asked for: the server failed, was
 * busy or was not reached. What an earlier read put on screen still stands then. Any other answer
 * (gone, refused) is about the thing itself.
 */
export function isPassingFailure(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status !== "number" || status === 408 || status === 429 || status >= 500;
}
