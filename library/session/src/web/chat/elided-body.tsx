/**
 * The values that a history window carries folded, fetched as the reader opens their row: this note
 * is mounted only then. Where the list opened it, for the mode or a search, nobody has asked, and
 * it is a button. While they come it shows how far they are, after a second; a failure says why and
 * has a Retry.
 */
import { createContext, useContext, useEffect, useState } from "react";
import { reportFor, S, elidedRecordsOf, transferAmount } from "@prismshadow/penguin-web/internal";
import type { ThinkingItem, ToolCallItem } from "@prismshadow/penguin-web/internal";

import type { ElidedBodies } from "./use-session-stream";
import {
  LineAction,
  NoticeLine,
  ReportAction,
  TransferLine,
  useDisclosureRequested,
  useElapsedPast,
} from "./body/transcript-parts";

/** How long a fetch may take before its progress shows. */
const QUIET_MS = 1_000;

export const ElidedBodiesContext = createContext<ElidedBodies | null>(null);

/** Whether a row has a note to carry: values still folded, or a fetch of them under way. */
export function hasElidedNote(item: ToolCallItem | ThinkingItem): boolean {
  return item.bodyLoad !== undefined || elidedRecordsOf(item).length > 0;
}

export function ElidedBodyNote({ item }: { item: ToolCallItem | ThinkingItem }) {
  const bodies = useContext(ElidedBodiesContext);
  const requested = useDisclosureRequested();
  useEffect(() => {
    if (requested) bodies?.load(item);
  }, [bodies, item, requested]);
  const [since] = useState(() => Date.now());
  const load = item.bodyLoad;
  const past = useElapsedPast(load !== undefined ? since : undefined, QUIET_MS);
  const words = S.chat.historyTransfer;
  if (load !== undefined && load.error !== null) {
    const report = reportFor(load.cause, {
      what: "the full content of a folded value could not be loaded",
    });
    return (
      <NoticeLine
        className="my-0"
        actions={
          <>
            <LineAction onClick={() => bodies?.load(item)}>{S.common.retry}</LineAction>
            {report !== null && <ReportAction report={report} />}
          </>
        }
      >
        {words.bodyFailed(load.error)}
      </NoticeLine>
    );
  }
  if (load === undefined && !requested && bodies) {
    return <LineAction onClick={() => bodies.load(item)}>{words.bodyLoad}</LineAction>;
  }
  if (load === undefined || !past) return null;
  return (
    <TransferLine
      label={words.body}
      amount={transferAmount(load.doneBytes, load.totalBytes)}
      {...(load.totalBytes > 0 ? { value: load.doneBytes, max: load.totalBytes } : {})}
    />
  );
}
