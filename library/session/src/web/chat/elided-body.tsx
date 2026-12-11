/**
 * The folded values of a history window, unfolded on demand. A window carries a bulky value (a
 * tool's output, a long argument, a thinking block) as a preview, and the whole of it is fetched
 * the moment the reader opens its row: the note below sits in the row's body, which is mounted
 * only while the row is open, so mounting it is the fetch's start. A row opened by its list
 * rather than by the reader — every step in the Expanded display mode, every step a transcript
 * search reveals — did not ask for the whole: there the note is a text action that fetches
 * only when pressed, so opening a long conversation never starts one fetch per folded
 * value.
 *
 * While the values come over the note is the transfer row (after a second, so a local fetch never
 * flashes it); a fetch that failed is a notice line like the transcript's others — 「[加载失败]：
 * 完整内容没能加载（原因）」 with 「[重试]」 after it — the failure in sight, never behind a "?".
 * When the values are in place the row shows them instead of the preview, and the note is gone.
 *
 * The loader reaches the rows through a context the message stream provides, so the subagents
 * panel's stream, which renders the same rows, unfolds them the same way.
 */
import { createContext, useContext, useEffect, useState } from "react";
import { reportFor } from "@prismshadow/penguin-ui";
import { S, elidedRecordsOf, transferAmount } from "@prismshadow/penguin-web/internal";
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
