/**
 * What of the organization sent this message, in place of its block: which one, what kind of
 * trigger, when, and its budget.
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
  const when = Number.isNaN(firedAt) ? t.firedAt : formatMessageTime(firedAt, locale);
  return (
    <HarnessNote
      icon={<Building2Icon />}
      label={S.chat.orgTriggerLabel}
      labelHidden
      subject={t.org}
      facts={when ? [what, when] : [what]}
      trailing={t.budget !== null ? S.chat.orgTriggerBudget(t.budget) : undefined}
    />
  );
}
