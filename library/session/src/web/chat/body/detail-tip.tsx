import type { ReactElement } from "react";
import { PromptInputDetailsHint, Tooltip, TooltipTrigger, cn } from "@prismshadow/penguin-kit";

/**
 * The hint of one item in the row under the message box: its whole name, which the row may have
 * shortened or left to its mark, and after it what a press does.
 */
export function DetailTip({
  name,
  mono = false,
  does,
  children,
}: {
  name: string;
  /** A path, in the code face. */
  mono?: boolean;
  does?: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <PromptInputDetailsHint>
        {/* One flow: beside a path of several lines, a column for these words would cost it more. */}
        <span className={cn("wrap-anywhere", mono && "leading-none")}>
          <span className={mono ? "font-mono" : undefined}>{name}</span>
          {does !== undefined && (
            <span className="ms-1.5 whitespace-nowrap text-background/70">{does}</span>
          )}
        </span>
      </PromptInputDetailsHint>
    </Tooltip>
  );
}
