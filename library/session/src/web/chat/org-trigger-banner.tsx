/**
 * Origin hint for a message the organization scheduler sent (the `[org_trigger]` block): the
 * block is not rendered verbatim; it folds into one harness note (HarnessNote, on the kit's
 * Marker), one quiet line in one type style: the organization's mark, which organization, what
 * kind of trigger and the event / message / ticket it names, when it fired (in the format the
 * messages under it use), and the budget line as a value of its own at the line's end. The mark
 * carries the fixed phrase as its name. The trigger's body renders as usual below.
 */
import { Building2Icon } from "lucide-react";
import { S, formatMessageTime, useLocale } from "@prismshadow/penguin-web/internal";

import { summarizeOrgTrigger, type OrgTriggerOrigin } from "./org-trigger";
import { HarnessNote } from "./body/transcript-parts";

export function OrgTriggerBanner({ origin }: { origin: OrgTriggerOrigin }) {
  const { locale } = useLocale();
  const t = summarizeOrgTrigger(origin);
  const kind = S.chat.orgTriggerKinds[t.kind] ?? t.kind;
  const what =
    t.subject === null
      ? kind
      : `${kind} ${t.change !== null ? `${t.subject} (${t.change})` : t.subject}`;
  const firedAt = t.firedAt !== null ? Date.parse(t.firedAt) : NaN;
  return (
    <HarnessNote
      icon={<Building2Icon />}
      label={S.chat.orgTriggerLabel}
      labelHidden
      subject={t.org}
      facts={[what, Number.isNaN(firedAt) ? t.firedAt : formatMessageTime(firedAt, locale)]}
      trailing={t.budget !== null ? S.chat.orgTriggerBudget(t.budget) : undefined}
    />
  );
}
