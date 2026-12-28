/**
 * One proposed hook change in full, with its two buttons: what it does in the proposer's words,
 * when it runs, what it can touch, and every file it changes.
 *
 * It shows the proposal it was opened with and sends that one's hashes back, whatever arrives
 * meanwhile: what is accepted is what was read, or the server refuses it. The proposer's words
 * are named as theirs, since an Agent wrote them.
 */
import { useState } from "react";
import type { HookProposalItem } from "@prismshadow/penguin-library-plugin/types";
import { Button, ChangeReview, Modal, NoticeStrip } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { S, localizedText, useLocale } from "@prismshadow/penguin-web/internal";
import { decideHook } from "./store";
import type { ConsentTarget } from "./store";

/** The switch for all of an Agent's hooks, and no package. */
const isSwitch = ({ kind }: HookProposalItem) => kind === "off" || kind === "on";

/** What a proposal is called wherever it is listed; one nobody made is named by what was found. */
export function proposalTitle(proposal: HookProposalItem): string {
  const t = S.hookConsent;
  if (proposal.kind === "off" || proposal.kind === "on") return t.switchTitle[proposal.kind];
  return proposal.found ? t.foundTitle(proposal.package) : proposal.says.title;
}

export function proposalReason(proposal: HookProposalItem): string {
  const t = S.hookConsent;
  if (isSwitch(proposal)) return t.switchWhy;
  return proposal.found ? t.foundWhy : t.says(proposal.says.why);
}

export function HookProposalReview({
  target,
  proposal,
  onClose,
}: {
  target: ConsentTarget;
  proposal: HookProposalItem;
  onClose: () => void;
}) {
  const { locale } = useLocale();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const t = S.hookConsent;
  const { projectId, agentId, machineId } = target;

  const decide = async (choice: "accept" | "decline") => {
    setBusy(choice);
    const done = await decideHook(target, () =>
      choice === "accept"
        ? api.acceptHookProposal(projectId, agentId, proposal, machineId)
        : api.declineHookProposal(projectId, agentId, proposal.id, machineId),
    );
    setBusy(null);
    if (done || choice === "accept") onClose();
  };

  const runs = [
    ...(proposal.runs.userPrompt ? [t.runs.userPrompt] : []),
    ...(proposal.runs.preToolUse ? [t.runs.preToolUse] : []),
    ...(proposal.runs.stop ? [t.runs.stop] : []),
  ];
  const facts = [
    ...(isSwitch(proposal)
      ? []
      : [
          {
            label: t.package,
            value: <span className="font-mono text-xs">{proposal.package}</span>,
          },
        ]),
    { label: t.what, value: t.kinds[proposal.kind] },
    ...(proposal.kind === "remove" || isSwitch(proposal)
      ? []
      : [
          { label: t.when, value: runs.join(t.join) || t.never },
          {
            label: t.can,
            value: proposal.touches.map((touch) => t.touches[touch]).join(t.join) || t.nothing,
          },
        ]),
    ...proposal.settings.map((s) => ({
      label: localizedText(locale, s.title, s.titleZh) ?? s.name,
      value: s.from === undefined ? String(s.to) : t.fromTo(s.from, s.to),
    })),
  ];
  return (
    <Modal
      open
      title={proposalTitle(proposal)}
      onClose={onClose}
      widthClass="sm:max-w-3xl"
      footer={
        <>
          <Button
            size="sm"
            loading={busy === "decline"}
            disabled={busy !== null}
            onClick={() => void decide("decline")}
          >
            {t.decline}
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={busy === "accept"}
            disabled={busy !== null}
            onClick={() => void decide("accept")}
          >
            {t.accept}
          </Button>
        </>
      }
    >
      <ChangeReview
        reason={proposalReason(proposal)}
        facts={facts}
        files={proposal.files}
        labels={t.files}
      />
      {proposal.kind !== "remove" && !isSwitch(proposal) && (
        <NoticeStrip tone="attention" className="mt-4 rounded-md border px-3 py-2 text-xs">
          {t.caution}
        </NoticeStrip>
      )}
    </Modal>
  );
}
