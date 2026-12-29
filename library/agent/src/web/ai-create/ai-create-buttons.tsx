/** The two ways to make something, side by side: with AI, and by hand. */
import { Button, cn } from "@prismshadow/penguin-kit";
import { HandIcon, WandSparklesIcon } from "lucide-react";

import { S } from "@prismshadow/penguin-web/internal";

export interface AiCreateButtonsProps {
  onAi: () => void;
  /** The AI path's label; `S.aiCreate.withAi` by default. */
  aiLabel?: string;
  /** Absent: the manual path is not offered on this surface. */
  onManual?: () => void;
  /** The manual path's label; `S.aiCreate.manual` by default. */
  manualLabel?: string;
  /** `sm` (28px, the default) or `md` (32px, the form rung). */
  size?: "sm" | "md";
  /** Greys both paths. */
  disabled?: boolean;
  /**
   * For a form whose data failed to load. The AI way stays: it is often the one that repairs it.
   */
  manualDisabled?: boolean;
  className?: string;
}

export function AiCreateButtons({
  onAi,
  aiLabel,
  onManual,
  manualLabel,
  size = "sm",
  disabled,
  manualDisabled,
  className,
}: AiCreateButtonsProps) {
  const rung = size === "md" ? "default" : "sm";
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Button size={rung} disabled={disabled} onClick={onAi}>
        <WandSparklesIcon aria-hidden />
        {aiLabel ?? S.aiCreate.withAi}
      </Button>
      {onManual !== undefined && (
        <Button
          size={rung}
          variant="outline"
          disabled={disabled === true || manualDisabled === true}
          onClick={onManual}
        >
          <HandIcon aria-hidden />
          {manualLabel ?? S.aiCreate.manual}
        </Button>
      )}
    </div>
  );
}
