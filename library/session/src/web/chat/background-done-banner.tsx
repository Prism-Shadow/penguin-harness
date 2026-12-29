/** The notice that a background task has ended, as a line that opens to its report. */
import { CodeBlock, CodeBlockContent } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { BackgroundTaskDone } from "./agent-handoff";
import { ActivityGroup } from "./body/activity-card";
import { LinkedText } from "./linked-text";

export function BackgroundDoneBanner({
  done,
  body,
  persistKey,
}: {
  done: BackgroundTaskDone;
  body: string;
  persistKey?: string;
}) {
  const state =
    done.status === "completed" ? "done" : done.status === "stopped" ? "stopped" : "failed";
  return (
    <ActivityGroup
      kind="event"
      state={state}
      stateLabel={done.status}
      title={S.chat.backgroundDone(done.kind, done.status)}
      persistKey={persistKey ?? `bg-${done.id}`}
    >
      <CodeBlock size="sm">
        <CodeBlockContent wrap className="max-h-72">
          <LinkedText text={body ? `${done.id}\n${body}` : done.id} />
        </CodeBlockContent>
      </CodeBlock>
    </ActivityGroup>
  );
}
