/**
 * A settings group's Advanced fold: the fields a group marks `advanced`, collapsed by default
 * under the kit's Fold, so the page leads with what most people change; open, its card of rows
 * sits under the trigger. The trigger carries `aria-expanded` and `aria-controls`, and the panel
 * stays mounted (hidden while folded) so the reference always resolves and a field keeps its
 * draft while folded.
 */
import type { ReactNode } from "react";

import { Fold, FoldContent, FoldTrigger } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

export function AdvancedFold({
  children,
  defaultOpen = false,
}: {
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <Fold defaultOpen={defaultOpen} className="flex flex-col gap-2">
      <FoldTrigger size="sm" className="self-start">
        {S.settings.pluginAdvanced}
      </FoldTrigger>
      <FoldContent keepMounted className="flex flex-col gap-4">
        {children}
      </FoldContent>
    </Fold>
  );
}
