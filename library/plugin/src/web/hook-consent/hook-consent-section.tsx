/**
 * The user's consent on the Agent's Hooks sub-page: the switch that makes it needed, the changes
 * that wait, the settings hook packages offer, and the last change to each package with its undo.
 */
import { useState } from "react";
import type {
  AgreedHookItem,
  HookConsentView,
  HookProposalItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Button,
  ConfirmModal,
  ICONS,
  Input,
  ListRow,
  Pill,
  SettingsList,
  ToggleRow,
  useFormDraft,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  formatDateTime,
  localizedText,
  useInstantSetting,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import { HookProposalReview, proposalReason, proposalTitle } from "./hook-proposal-review";
import { decideHook, useHookConsent } from "./store";
import type { ConsentTarget } from "./store";

export function HookConsentSection({
  target,
  onChanged,
}: {
  target: ConsentTarget;
  /** The hooks folder changed: the page reads its lists again. */
  onChanged: () => void;
}) {
  const view = useHookConsent(target);
  const [reviewing, setReviewing] = useState<HookProposalItem | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [undoing, setUndoing] = useState<AgreedHookItem | null>(null);
  const [busy, setBusy] = useState(false);
  const t = S.hookConsent;
  const { projectId, agentId, machineId } = target;
  const guard = useInstantSetting(view?.guarded ?? false, (on: boolean) =>
    decideHook(target, () => api.setHookConsent(projectId, agentId, on, machineId)),
  );
  // A server from before this has nothing to say, and gets no switch.
  if (view === null) return null;

  const run = async (send: () => Promise<HookConsentView>, after: () => void) => {
    setBusy(true);
    await decideHook(target, send);
    setBusy(false);
    after();
    onChanged();
  };
  const waiting = view.proposals.filter((p) => p.status === "pending");
  const changed = view.packages.filter((p) => p.canUndo || p.problem !== undefined);
  const settings = view.packages.flatMap((p) =>
    p.settings.map((setting) => ({ package: p.name, setting })),
  );
  return (
    <>
      <ToggleRow
        variant="card"
        label={t.guard}
        info={t.guardInfo}
        checked={guard.value}
        disabled={guard.busy}
        onChange={(on) => (on ? void guard.set(true) : setTurningOff(true))}
      />
      {waiting.length > 0 && (
        <SettingsList label={t.waitingList} loading={false} empty="">
          {waiting.map((p) => (
            <ListRow
              key={p.id}
              as="li"
              // Whole on a narrow screen too: it is what the user is asked.
              title={<span className="whitespace-normal">{proposalTitle(p)}</span>}
              description={proposalReason(p)}
              trailing={
                <Button size="sm" variant="primary" onClick={() => setReviewing(p)}>
                  {t.review}
                </Button>
              }
            />
          ))}
        </SettingsList>
      )}
      {changed.length > 0 && (
        <SettingsList label={t.changedList} loading={false} empty="">
          {changed.map((p) => (
            <ListRow
              key={p.name}
              as="li"
              title={<span className="font-mono text-xs font-semibold">{p.name}</span>}
              titleTrail={p.installed ? undefined : <Pill>{t.files.removed}</Pill>}
              description={
                p.problem !== undefined
                  ? t.problem(p.problem)
                  : t.changedAt(formatDateTime(p.changedAt))
              }
              trailing={
                p.canUndo && (
                  <Button size="sm" onClick={() => setUndoing(p)}>
                    {t.undo}
                  </Button>
                )
              }
            />
          ))}
        </SettingsList>
      )}
      {settings.map(({ package: name, setting }) => (
        <HookSettingForm
          key={`${name}:${setting.name}`}
          target={target}
          name={name}
          setting={setting}
        />
      ))}

      {reviewing !== null && (
        <HookProposalReview
          key={reviewing.id}
          target={target}
          proposal={reviewing}
          onClose={() => {
            setReviewing(null);
            onChanged();
          }}
        />
      )}
      <ConfirmModal
        open={turningOff}
        title={t.offTitle}
        busy={guard.busy}
        onClose={() => setTurningOff(false)}
        onConfirm={() => void guard.set(false).then(() => setTurningOff(false))}
        confirmLabel={t.offConfirm}
        cancelLabel={S.common.cancel}
      >
        <p className="text-sm text-fg">{t.offTitle}</p>
        <p className="mt-1 text-sm text-fg-muted">{t.offBody}</p>
      </ConfirmModal>
      <ConfirmModal
        open={undoing !== null}
        tone="primary"
        glyph={ICONS.undo}
        title={undoing === null ? "" : t.undoTitle(undoing.name)}
        busy={busy}
        onClose={() => setUndoing(null)}
        onConfirm={() => {
          if (undoing === null) return;
          void run(
            () => api.undoHookChange(projectId, agentId, undoing.name, undoing.hash, machineId),
            () => setUndoing(null),
          );
        }}
        confirmLabel={t.undo}
        cancelLabel={S.common.cancel}
      >
        {undoing !== null && <p className="text-sm text-fg">{t.undoTitle(undoing.name)}</p>}
        <p className="mt-1 text-sm text-fg-muted">{t.undoBody}</p>
      </ConfirmModal>
    </>
  );
}

/** One number a hook package lets its user set; it applies on Save. */
function HookSettingForm({
  target: { projectId, agentId, machineId },
  target,
  name,
  setting,
}: {
  target: ConsentTarget;
  name: string;
  setting: AgreedHookItem["settings"][number];
}) {
  const { locale } = useLocale();
  const { draft, setDraft, dirty } = useFormDraft(String(setting.value), {
    normalize: (text) => (text.trim() === "" ? text : Number(text)),
  });
  const [busy, setBusy] = useState(false);
  const value = Number(draft);
  const valid =
    draft.trim() !== "" && Number.isInteger(value) && value >= setting.min && value <= setting.max;
  const save = async () => {
    setBusy(true);
    await decideHook(target, () =>
      api.saveHookSettings(projectId, agentId, name, { [setting.name]: value }, machineId),
    );
    setBusy(false);
  };
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && dirty) void save();
      }}
    >
      <div className="min-w-0 flex-1 sm:max-w-md">
        <Input
          size="sm"
          type="number"
          min={setting.min}
          max={setting.max}
          step={1}
          label={localizedText(locale, setting.title, setting.titleZh) ?? setting.name}
          value={draft}
          disabled={busy}
          error={valid ? undefined : S.hookConsent.range(setting.min, setting.max)}
          onChange={(e) => setDraft(e.target.value)}
        />
      </div>
      <Button size="sm" variant="primary" type="submit" loading={busy} disabled={!valid || !dirty}>
        {S.common.save}
      </Button>
    </form>
  );
}
