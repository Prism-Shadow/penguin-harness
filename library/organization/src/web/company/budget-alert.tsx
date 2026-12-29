import type { OrgBudgetAlert } from "@prismshadow/penguin-library-organization/types";
import { Alert, AlertDescription, AlertTitle } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

/** Who is near their budget, or stopped by it, in one sentence; how to go on where it stopped them. */
export function BudgetAlert({
  paused = false,
  alerts,
  names,
}: {
  /** The budget has stopped them; otherwise they are near it. */
  paused?: boolean;
  alerts: readonly OrgBudgetAlert[];
  names: ReadonlyMap<string, string>;
}) {
  if (alerts.length === 0) return null;
  const words = S.company.finance;
  const who = words.listOf(alerts.map((a) => names.get(a.agentId) ?? a.agentId));
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>
        {paused ? words.pausedAlert(who, alerts.length) : words.warnedAlert(who, alerts.length)}
      </AlertTitle>
      {paused && <AlertDescription>{words.alertsHint}</AlertDescription>}
    </Alert>
  );
}
