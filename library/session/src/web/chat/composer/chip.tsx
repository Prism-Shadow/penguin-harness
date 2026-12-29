import type { ReactNode } from "react";
import { XIcon } from "lucide-react";
import {
  Badge,
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";

/** One staged chip above the text body: a mark, a name, an optional control, and its ×. */
export interface StagedChip {
  key: string;
  label: string;
  /** Set in the code face: an Agent id, a skill name. */
  mono?: boolean;
  icon?: ReactNode;
  /** What the chip means, on hover. */
  tooltip?: string;
  removeLabel: string;
  onRemove: () => void;
  /** A control inside the chip after its name (the goal's budget). */
  control?: ReactNode;
}

/**
 * A chip of the composer's chip row: a pill, as the conversation's chips are (DESIGN.md Shape),
 * its name cut to one line with the whole of it — and what the chip does — in a tooltip.
 */
export function ComposerChip({ chip }: { chip: StagedChip }) {
  const name = (
    <span className={cn("min-w-0 truncate", chip.mono && "font-mono")}>{chip.label}</span>
  );
  return (
    <Badge variant="outline" size="lg">
      {chip.icon}
      {chip.tooltip !== undefined ? (
        <Tooltip>
          <TooltipTrigger render={<span className="flex min-w-0" />}>{name}</TooltipTrigger>
          <TooltipContent className="max-w-72">{chip.tooltip}</TooltipContent>
        </Tooltip>
      ) : (
        name
      )}
      {chip.control}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={chip.removeLabel}
              onClick={chip.onRemove}
            />
          }
        >
          <XIcon />
        </TooltipTrigger>
        <TooltipContent>{chip.removeLabel}</TooltipContent>
      </Tooltip>
    </Badge>
  );
}
