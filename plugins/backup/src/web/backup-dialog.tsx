/**
 * Back up now (Settings › Server › Backup & move): the choices, then the backup's progress, then
 * its result, in one dialog.
 *
 * - The choices, in ruled sections, measured as the dialog opens: what the backup holds, part by
 *   part with its size (caches are left out, which one muted line says; the logs only when "Include
 *   logs" is ticked); the Workspaces outside the data root, each with its path and size, none
 *   ticked to begin with; the secrets — a passphrase typed twice carries them, encrypted, and the
 *   plain warning that a forgotten passphrase cannot be recovered; left empty, the line says which
 *   secrets a restore leaves to type in again; and where to save it — a folder on the server's
 *   computer, which the desktop app also lets the person pick with the system's dialog. When the
 *   proposed folder lacks the room, the dialog says how much is needed and Start waits.
 * - While it runs: the bytes read against the estimate and the Project being read, and Cancel.
 *   Closing the dialog leaves it running; the page shows it too.
 * - At the end: the file's path, its size and how long it took — with "Show in folder" in the
 *   desktop app and a download link in a browser — and, when conversations were running, that
 *   their last turn may be incomplete. After the first backup made by hand, a line suggests
 *   automatic backups: «Turn on» closes the dialog with the page's switch on, ready to save.
 *   A failure says why; a cancel that nothing was left.
 */
import { useEffect, useState } from "react";
import { useStore } from "zustand/react";
import {
  Button,
  Checkbox,
  CloseButton,
  CopyButton,
  ICONS,
  ICON_GAP,
  ICON_SIZE,
  GlyphIcon,
  Input,
  Modal,
  PasswordInput,
  SettingsGroup,
  Spinner,
  TransferProgress,
  Waiting,
} from "@prismshadow/penguin-ui";
import { apiErrorText, toneInk } from "@prismshadow/penguin-web-plugin";
import type { BackupJob, BackupMeasureResponse } from "../types";
import * as api from "./api";
import {
  LISTED_PARTS,
  canStart,
  estimateBytes,
  initialForm,
  lacksSpace,
  passphraseMismatch,
  startRequest,
  type BackupForm,
} from "./backup-form";
import { formatSeconds, formatSize, secretKindsText } from "./backup-format";
import type { BackupPageStore } from "./backup-state";
import { restoreBridge } from "./restore-bridge";
import { S } from "./strings";

export function BackupDialog({ store, onClose }: { store: BackupPageStore; onClose: () => void }) {
  const state = useStore(store);
  const job = state.status?.job ?? null;
  const [measure, setMeasure] = useState<BackupMeasureResponse | null>(null);
  const [measureError, setMeasureError] = useState<string | null>(null);
  const [form, setForm] = useState<BackupForm | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  /** The backup this dialog started: its end is shown here, an older one's is not. */
  const [own, setOwn] = useState<string | null>(null);

  const running = job?.state === "running";
  const ended = !running && own !== null && job?.id === own ? job : null;
  const choosing = !running && ended === null;

  useEffect(() => {
    if (!choosing || measure !== null) return;
    let live = true;
    setMeasureError(null);
    api.measureBackup().then(
      (m) => {
        if (!live) return;
        setMeasure(m);
        setForm((f) => f ?? initialForm(m));
      },
      (err: unknown) => {
        if (live) setMeasureError(apiErrorText(err));
      },
    );
    return () => {
      live = false;
    };
  }, [choosing, measure]);

  const start = async () => {
    if (measure === null || form === null) return;
    setStarting(true);
    setStartError(null);
    try {
      const started = await store.getState().start(startRequest(form));
      setOwn(started.id);
    } catch (err) {
      setStartError(apiErrorText(err));
    } finally {
      setStarting(false);
    }
  };

  const again = () => {
    setOwn(null);
    setMeasure(null);
  };

  let body;
  let footer;
  if (running && job !== null) {
    body = <BackupProgress job={job} />;
    footer = (
      <>
        <Button size="sm" variant="secondary" onClick={() => void store.getState().cancel()}>
          {S.backup.dialog.cancelBackup}
        </Button>
        <Button size="sm" onClick={onClose}>
          {S.backup.close}
        </Button>
      </>
    );
  } else if (ended !== null) {
    const suggest =
      ended.state === "done" &&
      state.schedule?.suggest === true &&
      !state.schedule.schedule.enabled;
    body = (
      <BackupEnded
        job={ended}
        reveal={state.canReveal}
        onReveal={() => void store.getState().reveal({ target: "backup" })}
        {...(suggest
          ? {
              suggestion: {
                onTurnOn: () => {
                  store.getState().turnOnSchedule();
                  onClose();
                },
                onDismiss: () => void store.getState().dismissSuggestion(),
              },
            }
          : {})}
      />
    );
    footer = (
      <>
        {ended.state !== "done" && (
          <Button size="sm" variant="secondary" onClick={again}>
            {S.backup.back}
          </Button>
        )}
        <Button size="sm" onClick={onClose}>
          {S.backup.close}
        </Button>
      </>
    );
  } else {
    body =
      measure === null || form === null ? (
        measureError !== null ? (
          <p role="alert" className="text-sm text-fg-muted">
            {S.backup.dialog.measureFailed(measureError)}
          </p>
        ) : (
          <div className="space-y-3">
            <p className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
              <Spinner size="xs" label={S.backup.dialog.measuring} />
              <span aria-hidden>{S.backup.dialog.measuring}</span>
            </p>
            <Waiting rows={5} />
          </div>
        )
      ) : (
        <BackupChoices measure={measure} form={form} onChange={setForm} error={startError} />
      );
    footer = (
      <>
        <Button size="sm" variant="secondary" onClick={onClose}>
          {S.backup.cancel}
        </Button>
        <Button
          size="sm"
          variant="primary"
          loading={starting}
          disabled={measure === null || form === null || !canStart(measure, form)}
          onClick={() => void start()}
        >
          {S.backup.dialog.start}
        </Button>
      </>
    );
  }

  return (
    <Modal
      open
      title={S.backup.dialog.title}
      onClose={onClose}
      widthClass="sm:max-w-2xl"
      footer={footer}
    >
      {body}
    </Modal>
  );
}

/** A size at a row's end, in tabular figures. */
function Size({ bytes }: { bytes: number | null }) {
  return (
    <span className="w-[5rem] shrink-0 text-right text-sm tabular-nums text-fg-muted">
      {bytes === null ? "" : formatSize(bytes)}
    </span>
  );
}

function BackupChoices({
  measure,
  form,
  onChange,
  error,
}: {
  measure: BackupMeasureResponse;
  form: BackupForm;
  onChange: (next: BackupForm) => void;
  error: string | null;
}) {
  const t = S.backup.dialog;
  const bridge = restoreBridge();
  const total = estimateBytes(measure, form);
  const mismatch = passphraseMismatch(form);
  const noSpace = lacksSpace(measure, form);
  const toggle = (ws: string, on: boolean) => {
    const next = new Set(form.workspaces);
    if (on) next.add(ws);
    else next.delete(ws);
    onChange({ ...form, workspaces: next });
  };
  const pick = async () => {
    const folder = await bridge?.chooseFolder({ defaultPath: form.folder });
    if (folder) onChange({ ...form, folder });
  };
  return (
    <div className="space-y-6">
      <SettingsGroup title={t.includes}>
        {LISTED_PARTS.filter((part) => part === "settings" || measure.parts[part] > 0).map(
          (part) => (
            <div key={part} className="flex min-w-0 items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm">{t.parts[part]}</span>
              <Size bytes={measure.parts[part]} />
            </div>
          ),
        )}
        <div className="flex min-w-0 items-center gap-3 py-2">
          <div className="min-w-0 flex-1">
            <Checkbox
              size="sm"
              checked={form.includeLogs}
              onChange={(on) => onChange({ ...form, includeLogs: on })}
              label={t.includeLogs}
            />
          </div>
          <Size bytes={measure.parts.logs} />
        </div>
        <div className="flex min-w-0 items-center gap-3 py-2">
          <span className="min-w-0 flex-1 text-sm font-medium">{t.total}</span>
          <span className="shrink-0 text-right text-sm font-medium tabular-nums">
            {formatSize(total)}
          </span>
        </div>
        <p className="py-2 text-xs text-fg-subtle">
          {t.contents(
            S.backup.counts(
              measure.counts.projects,
              measure.counts.agents,
              measure.counts.sessions,
            ),
          )}
        </p>
      </SettingsGroup>

      {measure.outside.length > 0 && (
        <SettingsGroup title={t.outside}>
          <p className="py-2 text-xs text-fg-subtle">{t.outsideHint}</p>
          {measure.outside.map((ws) => (
            <div key={ws.path} className="flex min-w-0 items-center gap-3 py-2">
              <Checkbox
                size="sm"
                checked={form.workspaces.has(ws.path)}
                disabled={ws.bytes === null}
                onChange={(on) => toggle(ws.path, on)}
                aria-label={ws.path}
              />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{ws.path}</span>
              {ws.bytes === null ? (
                <span className="shrink-0 text-xs text-fg-subtle">{t.outsideMissing}</span>
              ) : (
                <Size bytes={ws.bytes} />
              )}
            </div>
          ))}
        </SettingsGroup>
      )}

      <SettingsGroup title={t.secrets}>
        <div className="space-y-3 py-2">
          <p className="text-xs text-fg-muted">{t.secretsHint}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <PasswordInput
              size="sm"
              label={t.passphrase}
              autoComplete="new-password"
              value={form.passphrase}
              onChange={(e) => onChange({ ...form, passphrase: e.target.value })}
            />
            <PasswordInput
              size="sm"
              label={t.passphraseAgain}
              autoComplete="new-password"
              value={form.again}
              disabled={form.passphrase === "" && form.again === ""}
              error={mismatch ? t.passphraseMismatch : undefined}
              onChange={(e) => onChange({ ...form, again: e.target.value })}
            />
          </div>
          {form.passphrase === "" && (
            <p className="text-xs text-fg-subtle">
              {t.noSecrets(secretKindsText(measure.secrets))}
            </p>
          )}
        </div>
      </SettingsGroup>

      <SettingsGroup title={t.folder}>
        <div className="space-y-2 py-2">
          <div className="flex min-w-0 items-start gap-2">
            <div className="min-w-0 flex-1">
              <Input
                size="sm"
                className="font-mono"
                aria-label={t.folder}
                value={form.folder}
                invalid={noSpace}
                hint={bridge === null ? t.folderHint : undefined}
                onChange={(e) => onChange({ ...form, folder: e.target.value })}
              />
            </div>
            {bridge !== null && (
              <Button size="sm" variant="secondary" onClick={() => void pick()}>
                {t.chooseFolder}
              </Button>
            )}
          </div>
          {noSpace && measure.freeBytes !== null && (
            <p role="alert" className={`text-xs ${toneInk.danger}`}>
              {t.noSpace(formatSize(total), formatSize(measure.freeBytes))}
            </p>
          )}
          {error !== null && (
            <p role="alert" className={`text-xs ${toneInk.danger}`}>
              {error}
            </p>
          )}
        </div>
      </SettingsGroup>
    </div>
  );
}

/** The line of a backup under way: what is being read, the bytes against the estimate. */
export function BackupProgress({ job, size = "sm" }: { job: BackupJob; size?: "xs" | "sm" }) {
  const t = S.backup.dialog;
  const known = job.estimatedBytes > 0;
  return (
    <div className="space-y-2">
      <TransferProgress
        size={size}
        label={job.projectName !== null ? t.progressIn(job.projectName) : t.progressServer}
        amount={known ? t.amount(formatSize(job.bytesRead), formatSize(job.estimatedBytes)) : null}
        {...(known
          ? { value: Math.min(job.bytesRead, job.estimatedBytes), max: job.estimatedBytes }
          : {})}
      />
      <p className="text-xs text-fg-subtle">{t.progressNote}</p>
    </div>
  );
}

/** A backup's end: the file, or why there is none. */
export function BackupEnded({
  job,
  reveal,
  onReveal,
  suggestion,
}: {
  job: BackupJob;
  reveal: boolean;
  onReveal: () => void;
  /** Suggests automatic backups (after the first backup made by hand). */
  suggestion?: { onTurnOn: () => void; onDismiss: () => void };
}) {
  const t = S.backup.dialog;
  if (job.state === "cancelled") return <p className="text-sm text-fg-muted">{t.cancelled}</p>;
  if (job.state !== "done" || job.file === undefined) {
    return (
      <p role="alert" className={`flex items-start text-sm ${ICON_GAP.menu}`}>
        <GlyphIcon
          d={ICONS.alertCircle}
          size={ICON_SIZE.rowLead}
          className={`mt-0.5 shrink-0 ${toneInk.danger}`}
        />
        <span>
          {t.failed}
          {job.error !== undefined && (
            <span className="block text-xs text-fg-muted">{job.error.message}</span>
          )}
        </span>
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p className={`flex items-center text-sm font-medium ${ICON_GAP.menu}`}>
        <GlyphIcon d={ICONS.checkCircle} size={ICON_SIZE.rowLead} className={toneInk.success} />
        {t.done}
      </p>
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{job.file}</span>
        <CopyButton text={job.file} label={S.backup.copyPath} size="sm" className="shrink-0" />
        {reveal ? (
          <Button size="sm" variant="secondary" onClick={onReveal}>
            {S.backup.showInFolder}
          </Button>
        ) : (
          <a
            className="shrink-0 text-xs text-link underline-offset-2 hover:underline"
            href={api.backupDownloadUrl()}
            download
          >
            {S.backup.download}
          </a>
        )}
      </div>
      <p className="text-xs text-fg-muted">
        {t.doneLine(formatSize(job.bytes ?? 0), formatSeconds(job.ms ?? 0))}
      </p>
      {job.runningSessions > 0 && (
        <p className="text-xs text-fg-subtle">{t.runningNote(job.runningSessions)}</p>
      )}
      {suggestion !== undefined && (
        <div className="flex min-w-0 items-center gap-2 border-t border-line-muted pt-3">
          <p className="min-w-0 flex-1 text-xs text-fg-muted">{S.backup.schedule.suggest}</p>
          <Button size="sm" variant="secondary" onClick={suggestion.onTurnOn}>
            {S.backup.schedule.turnOn}
          </Button>
          <CloseButton label={S.backup.schedule.dismiss} onClose={suggestion.onDismiss} />
        </div>
      )}
    </div>
  );
}
