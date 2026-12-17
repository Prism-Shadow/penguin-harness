/**
 * The create pair in the "Create with AI" kit's words: two separate buttons, not a split control
 * or a menu, so both paths are visible at once — the wand (the AI path, the primary action) and
 * the hand (the manual path). Labelled "Create with AI" / "Create manually" unless the object has
 * a verb of its own ("Import with AI" / "Import manually").
 */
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
   * Greys the manual path alone — for a surface whose form needs data it failed to load. The AI
   * path stays live: it only composes a prompt and opens a conversation, often the one that
   * repairs what the failed load was reading.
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
