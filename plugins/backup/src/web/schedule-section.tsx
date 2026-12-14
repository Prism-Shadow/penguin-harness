/**
 * Settings › Server › Backup & move › Automatic backups: one form, saved with Save (its switch
 * included — it edits one record, the schedule).
 *
 * - The switch, off until turned on. While off, nothing else is drawn but, after the first backup
 *   made by hand, the suggestion to turn it on (once: dismissed, or turned on, it is gone).
 * - On: the folder (a path on the server's computer; the desktop app also offers the system's
 *   folder picker), the frequency, the time, how many backups to keep, and whether they carry the
 *   secrets — turned on, a passphrase typed twice; already on, the boxes left empty keep it.
 * - Under the form, while the saved schedule is on: one line with the last successful backup and
 *   the next one, and — when the last one failed — a line with the attention mark and why, with
 *   how many failed in a row.
 *
 * Leaving the page or the dialog with unsaved edits asks first; the dialog waits while Save is out.
 */
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand/react";
import {
  Button,
  CloseButton,
  GlyphIcon,
  ICONS,
  ICON_GAP,
  ICON_SIZE,
  Input,
  PasswordInput,
  PrefRow,
  Segmented,
  SettingsGroup,
  SettingsSection,
  TimeField,
  ToggleRow,
  toastSuccess,
  useFormDraft,
  useSaving,
} from "@prismshadow/penguin-ui";
import { ApiError, apiErrorText, formatDateTime, toneInk } from "@prismshadow/penguin-web-plugin";
import type { BackupScheduleRun, BackupScheduleStatus } from "../types";
import type { BackupPageStore } from "./backup-state";
import { restoreBridge } from "./restore-bridge";
import {
  KEEP_MAX,
  KEEP_MIN,
  asksPassphrase,
  canSave,
  draftOf,
  keepOf,
  needsPassphrase,
  passphraseMismatch,
  scheduleRequest,
} from "./schedule-form";
import { S } from "./strings";

/** The Settings dialog's unsaved-changes scope (the Web App's `SETTINGS_SCOPE`). */
const SETTINGS_SCOPE = "settings";

/** Why an automatic backup failed, in words: the reason's own for the codes it knows. */
export function failureReason(run: BackupScheduleRun): string {
  const code = run.error?.code ?? "";
  return S.backup.schedule.reasons[code] ?? run.error?.message ?? "";
}

export function ScheduleSection({ store }: { store: BackupPageStore }) {
  const status = useStore(store, (s) => s.schedule);
  if (status === null) return null;
  return <ScheduleForm store={store} status={status} />;
}

function ScheduleForm({ store, status }: { store: BackupPageStore; status: BackupScheduleStatus }) {
  const t = S.backup.schedule;
  const saved = status.schedule;
  const form = useFormDraft(draftOf(saved), { scope: SETTINGS_SCOPE });
  const { draft, patch } = form;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; text: string } | null>(null);
  useSaving(busy, SETTINGS_SCOPE);
  const bridge = restoreBridge();
  const root = useRef<HTMLDivElement>(null);

  // A saved change from elsewhere (another admin's page, the CLI) becomes the baseline, keeping
  // the edits under way.
  const savedKey = JSON.stringify(saved);
  const seen = useRef(savedKey);
  useEffect(() => {
    if (seen.current === savedKey) return;
    seen.current = savedKey;
    if (!form.dirty) form.adopt(draftOf(saved));
  }, [savedKey, saved, form]);

  // The suggestion's «Turn on», from this section or the backup dialog.
  const turnOn = useStore(store, (s) => s.scheduleTurnOn);
  const turned = useRef(turnOn);
  useEffect(() => {
    if (turned.current === turnOn) return;
    turned.current = turnOn;
    patch({ enabled: true });
    root.current?.scrollIntoView({ block: "nearest" });
  }, [turnOn, patch]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await store.getState().saveSchedule(scheduleRequest(draft, saved));
      seen.current = JSON.stringify(next.schedule);
      form.adopt(draftOf(next.schedule));
      toastSuccess(t.saved);
    } catch (err) {
      setError({ code: err instanceof ApiError ? err.code : "", text: apiErrorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    const folder = await bridge?.chooseFolder({ defaultPath: draft.folder });
    if (folder) patch({ folder });
  };

  const keepBad = draft.keep.trim() !== "" && keepOf(draft) === null;
  const mismatch = passphraseMismatch(draft);
  const folderError = error?.code === "folder_not_found" ? error.text : undefined;
  const otherError = error !== null && folderError === undefined ? error.text : null;

  return (
    <div ref={root}>
      <SettingsSection
        actions={
          <>
            <Button
              size="sm"
              disabled={!form.dirty || busy}
              onClick={() => {
                form.reset();
                setError(null);
              }}
            >
              {t.reset}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={busy}
              disabled={!form.dirty || busy || !canSave(draft, saved)}
              onClick={() => void save()}
            >
              {t.save}
            </Button>
          </>
        }
      >
        <SettingsGroup title={t.section}>
          <ToggleRow
            label={t.enabled}
            info={t.enabledInfo}
            checked={draft.enabled}
            onChange={(on) => patch({ enabled: on })}
          />
          {status.suggest && !draft.enabled && (
            <div className="flex min-w-0 items-center gap-2 py-3">
              <p className="min-w-0 flex-1 text-xs text-fg-muted">{t.suggest}</p>
              <Button size="sm" variant="secondary" onClick={() => patch({ enabled: true })}>
                {t.turnOn}
              </Button>
              <CloseButton
                label={t.dismiss}
                onClose={() => void store.getState().dismissSuggestion()}
              />
            </div>
          )}
          {draft.enabled && (
            <>
              <PrefRow label={t.folder} hint={t.folderHint}>
                <div className="flex w-80 min-w-0 items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <Input
                      size="sm"
                      className="font-mono"
                      aria-label={t.folder}
                      value={draft.folder}
                      {...(folderError !== undefined ? { error: folderError } : {})}
                      onChange={(e) => {
                        patch({ folder: e.target.value });
                        if (folderError !== undefined) setError(null);
                      }}
                    />
                  </div>
                  {bridge !== null && (
                    <Button size="sm" variant="secondary" onClick={() => void pick()}>
                      {S.backup.dialog.chooseFolder}
                    </Button>
                  )}
                </div>
              </PrefRow>
              <PrefRow label={t.every} info={t.everyInfo}>
                <div className="w-48">
                  <Segmented
                    cols={2}
                    value={draft.every}
                    onChange={(every) => patch({ every })}
                    options={[
                      { value: "daily", label: t.daily },
                      { value: "weekly", label: t.weekly },
                    ]}
                  />
                </div>
              </PrefRow>
              <PrefRow label={t.at}>
                <div className="w-36">
                  <TimeField
                    size="sm"
                    aria-label={t.at}
                    required
                    value={draft.at}
                    onChange={(at) => patch({ at })}
                  />
                </div>
              </PrefRow>
              <PrefRow label={t.keep} info={t.keepInfo}>
                <div className="w-28">
                  <Input
                    size="sm"
                    type="number"
                    inputMode="numeric"
                    aria-label={t.keep}
                    min={KEEP_MIN}
                    max={KEEP_MAX}
                    value={draft.keep}
                    {...(keepBad ? { error: t.keepInvalid } : {})}
                    onChange={(e) => patch({ keep: e.target.value })}
                  />
                </div>
              </PrefRow>
              <ToggleRow
                label={t.secrets}
                info={t.secretsInfo}
                checked={draft.secrets}
                onChange={(on) => patch({ secrets: on, passphrase: "", again: "" })}
              />
              {/* The passphrase rows belong to the secrets switch: rows of the same group, so
                  every theme draws them in the group's band, right under the switch. */}
              {asksPassphrase(draft) && (
                <>
                  <PrefRow label={t.passphrase}>
                    <div className="w-80 min-w-0">
                      <PasswordInput
                        size="sm"
                        aria-label={t.passphrase}
                        autoComplete="new-password"
                        placeholder={
                          needsPassphrase(draft, saved) ? t.passphraseNeeded : t.passphraseKeep
                        }
                        value={draft.passphrase}
                        onChange={(e) => patch({ passphrase: e.target.value })}
                      />
                    </div>
                  </PrefRow>
                  <PrefRow label={t.passphraseAgain}>
                    <div className="w-80 min-w-0">
                      <PasswordInput
                        size="sm"
                        aria-label={t.passphraseAgain}
                        autoComplete="new-password"
                        value={draft.again}
                        disabled={draft.passphrase === "" && draft.again === ""}
                        error={mismatch ? S.backup.dialog.passphraseMismatch : undefined}
                        onChange={(e) => patch({ again: e.target.value })}
                      />
                    </div>
                  </PrefRow>
                </>
              )}
            </>
          )}
        </SettingsGroup>
        {otherError !== null && (
          <p role="alert" className={`text-xs ${toneInk.danger}`}>
            {otherError}
          </p>
        )}
        {saved.enabled && <ScheduleRuns status={status} />}
      </SettingsSection>
    </div>
  );
}

/** The saved schedule's runs: the last success and the next, then the last failure, if any. */
function ScheduleRuns({ status }: { status: BackupScheduleStatus }) {
  const t = S.backup.schedule;
  const last = status.lastRun;
  const when =
    status.lastSuccess !== null ? t.lastSuccess(formatDateTime(status.lastSuccess.at)) : t.never;
  const next = status.running
    ? t.running
    : status.nextRun === null
      ? null
      : Date.parse(status.nextRun) <= Date.now()
        ? t.nextNow
        : t.next(formatDateTime(status.nextRun));
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-fg-muted">{when}</p>
      {next !== null && <p className="text-xs text-fg-muted">{next}</p>}
      {last?.outcome === "failed" && (
        <p role="status" className={`flex items-start text-xs ${ICON_GAP.row}`}>
          <GlyphIcon
            d={ICONS.triangleAlert}
            size={ICON_SIZE.inlineGlyph}
            className={`mt-px shrink-0 ${toneInk.attention}`}
          />
          <span className="min-w-0">
            {status.failures > 1
              ? t.failedInRow(status.failures, failureReason(last))
              : t.failed(failureReason(last))}
          </span>
        </p>
      )}
      {last?.outcome === "cancelled" && <p className="text-xs text-fg-subtle">{t.cancelled}</p>}
    </div>
  );
}
