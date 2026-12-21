/**
 * A harness-injected user message (`sender: "harness"` — a stop hook's continue, the goal
 * plugin's round protocol, a user_prompt hook's expansion context): rendered as an activity
 * card of the event kind (ActivityGroup) collapsed, in the background notice's form, rather than
 * as a user bubble — the text is machine-composed protocol, worth a glance, not a read. The hook glyph stands in
 * the status icon's place: the message is an event, not a step with an outcome. Expanded, the
 * full text shows in the tool cards' output styling, its web addresses as links; the Trace page
 * shows the raw message as-is.
 */
import { CodeBlock, CodeBlockContent, TraceIcon } from "@prismshadow/penguin-kit";
import { FishingHookIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

import { ActivityGroup } from "./body/activity-card";
import { LinkedText } from "./linked-text";

export function HarnessInjectedBanner({ text, persistKey }: { text: string; persistKey?: string }) {
  return (
    <ActivityGroup
      kind="event"
      state="done"
      {...(persistKey !== undefined ? { persistKey } : {})}
      mark={
        <TraceIcon>
          <FishingHookIcon />
        </TraceIcon>
      }
      title={S.chat.harnessInjected}
    >
      <CodeBlock size="sm">
        <CodeBlockContent wrap className="max-h-72">
          <LinkedText text={text} />
        </CodeBlockContent>
      </CodeBlock>
    </ActivityGroup>
  );
}
