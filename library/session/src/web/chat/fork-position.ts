/**
 * Where a conversation is forked from: the Trace position of one finished reply, read from the
 * conversation's history (a fork always sends the position, never display text or a timestamp).
 */
import type { MessagesResponse } from "@prismshadow/penguin-server/api";
import {
  api,
  createStreamModel,
  finalizeHistory,
  pushMessage,
} from "@prismshadow/penguin-web/internal";
import type { TaskStatsItem } from "@prismshadow/penguin-web/internal";

/** The last reply of a history that matches and can be forked at; undefined when there is none. */
export function forkPositionIn(
  messages: MessagesResponse["messages"],
  matches: (item: TaskStatsItem) => boolean,
): TaskStatsItem["forkPosition"] {
  const model = createStreamModel();
  for (const message of messages) pushMessage(model, message);
  finalizeHistory(model);
  const match = [...model.items]
    .reverse()
    .find(
      (item): item is TaskStatsItem =>
        item.kind === "task_stats" && item.forkPosition !== undefined && matches(item),
    );
  return match?.forkPosition;
}

/** The same, asking the server for the conversation's history. */
export async function findForkPosition(
  sessionId: string,
  matches: (item: TaskStatsItem) => boolean,
): Promise<TaskStatsItem["forkPosition"]> {
  const history = await api.getMessages(sessionId);
  return forkPositionIn(history.messages, matches);
}
