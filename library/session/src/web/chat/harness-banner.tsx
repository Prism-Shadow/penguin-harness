/**
 * A message that the harness wrote (a hook, a round of a goal), as a line that opens to its text.
 * It is an event and no step, so it has the hook's mark and no state.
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
