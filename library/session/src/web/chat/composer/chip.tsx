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

/** A chip over the text: a mark, a name cut to one line, perhaps a control, and its ×. */
export function ComposerChip(chip: {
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
}) {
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
