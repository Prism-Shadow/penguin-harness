/** Main's marks of an organization, for the sidebar until it is drawn with the kit. */
import type { OrgStatus } from "@prismshadow/penguin-library-organization/types";
import { ICONS, Pill, type ToneName } from "@prismshadow/penguin-ui";
import { S, toneDot } from "@prismshadow/penguin-web/internal";

import { ORG_STATUS_TONE, orgStatusKind, type OrgStatusKind } from "./shell-org-status";

/** Circled exclamation: the mark of an invalid chart entry or ticket file, and of the finance page's alert count. */
export const INVALID_ICON = ICONS.alertCircle;

/** The label of an organization's headline state. */
function orgStatusLabel(kind: OrgStatusKind): string {
  if (kind === "invalid") return S.company.orgInvalid;
  return kind === "paused" ? S.company.statusPaused : S.company.statusActive;
}

/** An organization's headline state in words, for an accessible name that has to carry it. */
export function orgStatusText(org: { status: OrgStatus; invalid?: string }): string {
  return orgStatusLabel(orgStatusKind(org));
}

const ORG_STATUS_BADGE: Record<OrgStatusKind, ToneName> = {
  invalid: "danger",
  paused: "attention",
  active: "success",
};

/** An organization's headline state as a pill: invalid configuration outranks paused, paused outranks active. The reason rides in the tooltip when the configuration is invalid. */
export function OrgStatusPill({ org }: { org: { status: OrgStatus; invalid?: string } }) {
  const kind = orgStatusKind(org);
  return (
    <Pill
      tone={ORG_STATUS_BADGE[kind]}
      {...(org.invalid !== undefined ? { tooltip: org.invalid } : {})}
    >
      {orgStatusLabel(kind)}
    </Pill>
  );
}

/** The same state as a 6px dot (the switcher's rows), its name in the tooltip and sr text. */
export function OrgStatusDot({ org }: { org: { status: OrgStatus; invalid?: string } }) {
  const kind = orgStatusKind(org);
  const label = orgStatusLabel(kind);
  return (
    <span data-tooltip={label} className="inline-flex shrink-0 items-center">
      <span className={`block h-1.5 w-1.5 rounded-full ${toneDot[ORG_STATUS_TONE[kind]]}`} />
      <span className="sr-only">{label}</span>
    </span>
  );
}
