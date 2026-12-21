/**
 * Completion notice of a background task (`[background_task_done]`, a harness-injected user
 * message reporting that a run_in_background command/subagent settled): an activity card of
 * the event kind (ActivityGroup), so collapsed it reads exactly like a settled "Done" work group
 * head (same chrome, title styling, sticky pinning against the scrollport, the same look in every
 * theme), showing only the outcome label; expanded, the report body (registry handle, what ran,
 * exit detail, output tail) renders in the tool cards' output styling, its web addresses as
 * links. The Trace page shows the raw marker text as-is.
 */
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
