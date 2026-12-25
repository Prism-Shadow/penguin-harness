/**
 * How a scheduled task is made, wherever a list of them stands: say it to the Agent, or fill the
 * form in. A member can't write files, so for them it is the one button that asks the Agent.
 */
import { Button, CreateMenu } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

export function ScheduleCreate({
  variant = "default",
  align = "end",
  onAi,
  onManual,
}: {
  /** `outline` beside a conversation, whose main action is sending a message. */
  variant?: "default" | "outline";
  /** `start` where the button stands at the start of its row. */
  align?: "start" | "end";
  onAi: () => void;
  onManual?: () => void;
}) {
  const { ai, aiHint, own, ownHint } = S.schedule.create;
  if (onManual === undefined)
    return (
      <Button size="sm" variant={variant} onClick={onAi}>
        {ai}
      </Button>
    );
  return (
    <CreateMenu
      label={S.schedule.addTitle}
      variant={variant}
      align={align}
      ways={[
        { key: "ai", title: ai, hint: aiHint, onSelect: onAi },
        { key: "own", title: own, hint: ownHint, onSelect: onManual },
      ]}
    />
  );
}
