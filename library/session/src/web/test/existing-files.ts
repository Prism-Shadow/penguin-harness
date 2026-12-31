/** A conversation whose files all exist, for a test that is about something else than its files. */
import type { NamedFiles } from "@prismshadow/penguin-library-session/web/chat/named-files";

export const existingFiles = (): NamedFiles => ({
  shown: false,
  told: () => {},
  ended: () => {},
  existing: (paths) => new Set(paths),
  unknown: () => [],
  ask: async () => {},
});
