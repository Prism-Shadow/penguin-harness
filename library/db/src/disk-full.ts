/** SQLITE_FULL: the disk had no room for the write, and nothing of it was made. */
const SQLITE_FULL = 13;

/** Whether the database refused a write because the disk is full. */
export function isDiskFull(err: unknown): boolean {
  const code = (err as { errcode?: unknown } | null)?.errcode;
  // The low byte is the error, the rest says where it came up.
  return typeof code === "number" && (code & 0xff) === SQLITE_FULL;
}
