import type { OrgBudgetAlert } from "@prismshadow/penguin-library-organization/types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  MetaLine,
  MetaLineItem,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { formatDateTime, S } from "@prismshadow/penguin-web/internal";

/** Who is near their budget, or stopped by it, in one sentence, and since when; how to go on where it stopped them. */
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
  const nameOf = (a: OrgBudgetAlert) => names.get(a.agentId) ?? a.agentId;
  const who = words.listOf(alerts.map(nameOf));
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>
        {paused ? words.pausedAlert(who, alerts.length) : words.warnedAlert(who, alerts.length)}
      </AlertTitle>
      <AlertDescription>
        <MetaLine>
          {alerts.map((a) => {
            const at = paused ? a.pausedAt : a.warnedAt;
            return (
              at !== undefined && (
                <MetaLineItem key={a.agentId}>
                  {words.alertSince(formatDateTime(at), alerts.length > 1 ? nameOf(a) : undefined)}
                </MetaLineItem>
              )
            );
          })}
        </MetaLine>
        {paused && words.alertsHint}
      </AlertDescription>
    </Alert>
  );
}
