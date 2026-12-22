import type { ReactElement } from "react";
import { Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";

/**
 * The hint of one item in the row under the message box: its whole name, which the row may have
 * shortened or left to its mark, and under it what a press does.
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
      <TooltipContent className="max-w-96">
        <span className={cn("block wrap-anywhere", mono && "font-mono")}>{name}</span>
        {does}
      </TooltipContent>
    </Tooltip>
  );
}
