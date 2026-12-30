/**
 * The server's settings (`/api/admin/settings`) for the cards that stand in it: read once for all of
 * them. While they can't be read, one notice stands in the cards' place, never switches with guessed
 * values, and the answer brings the cards.
 */
import { useCallback, useRef, useState, type ReactNode } from "react";
import type { ServerSettings } from "@prismshadow/penguin-server/api";
import { ReadFailed, S, adminGetSettings } from "@prismshadow/penguin-web/internal";

/** The one answer. A card leaves the failure unsaid: it is said in its place. */
export type ReadServerSettings = () => Promise<ServerSettings>;

export function ServerSettingsRead({
  otherwise,
  children,
}: {
  /** What works without them too, under the notice. */
  otherwise?: ReactNode;
  children: (read: ReadServerSettings) => ReactNode;
}) {
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null);
  const answer = useRef<Promise<ServerSettings> | null>(null);
  const ask = useCallback(() => {
    const asked = adminGetSettings().then(({ settings }) => settings);
    answer.current = asked;
    void asked.then(
      () => setFailure(null),
      (cause: unknown) => setFailure({ cause }),
    );
    return asked;
  }, []);
  const read = useCallback(() => answer.current ?? ask(), [ask]);

  if (failure === null) return children(read);
  return (
    <>
      <ReadFailed
        title={S.readFailed.serverSettings}
        cause={failure.cause}
        context={{ what: "the server's settings could not be read" }}
        onRetry={() => ask().catch(() => undefined)}
      />
      {otherwise}
    </>
  );
}
