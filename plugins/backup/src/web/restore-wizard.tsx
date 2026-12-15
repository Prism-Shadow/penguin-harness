/**
 * Restore from a backup, in the desktop app: the steps of `penguin backup restore`, which the
 * desktop shell runs for the page (restore-bridge.ts), drawn as one dialog.
 *
 * 1. Choose the file, in the system's open dialog. A file the app cannot restore says why there —
 *    one made by a newer version offers «Check for updates».
 * 2. The backup: when it was made, from which system and folder, by which version (and that it is
 *    brought up to date when the versions differ), what it holds, its size, and whether it carries
 *    the secrets.
 * 3. The passphrase, when it carries secrets — or skip them. A wrong one brings the person back
 *    here, with the reason; the unpacked backup is kept, so the next try resumes after it.
 * 4. Where things go, when the backup came from other paths: each Workspace outside the data root
 *    with its suggested place, which can be typed or picked in the system's folder dialog, or
 *    emptied to map it nowhere. A packed one says so.
 * 5. The confirmation: where what is here now is kept, and that everyone is signed out.
 * 6. The run, one line per step: stopping the server, unpacking, putting secrets and paths back,
 *    replacing the data root, starting the server. It cannot be closed while it runs. A failure
 *    marks its line and says why; the server is running again on the data that was there.
 *
 * Until the confirmation nothing changes, and Cancel forgets the chosen file. On success the shell
 * loads the app afresh on the restored data, and the layer shows what is left to do
 * (restore-layer.tsx).
 */
import { useEffect, useRef, useState } from "react";
import {
  Button,
  Checkbox,
  Input,
  KeyValue,
  KeyValueRow,
  Modal,
  PasswordInput,
  SettingsGroup,
  Spinner,
  StepLine,
  TransferProgress,
} from "@prismshadow/penguin-ui";
import { formatDateTime, toneInk } from "@prismshadow/penguin-web-plugin";
import * as api from "./api";
import { formatSize, formatSystem } from "./backup-format";
import type { RestorePlanView } from "../types";
import {
  isTooNew,
  type RestoreBridge,
  type RestoreChoice,
  type RestoreFailure,
  type RestoreRunState,
} from "./restore-bridge";
import {
  RUN_LINES,
  initialAnswers,
  passphraseDone,
  restorePages,
  runLine,
  runLineStates,
  startRequestOf,
  type RestoreAnswers,
  type RunLine,
} from "./restore-flow";
import { S } from "./strings";

/** A refusal or a failure in the person's language: the code's words, else the shell's sentence. */
export function restoreErrorText(error: RestoreFailure): string {
  return S.backup.wizard.errors[error.code] ?? error.message;
}

export function RestoreWizard({ bridge, onClose }: { bridge: RestoreBridge; onClose: () => void }) {
  const t = S.backup.wizard;
  const [choice, setChoice] = useState<RestoreChoice | null>(null);
  const [reading, setReading] = useState(false);
  const [page, setPage] = useState(0);
  const [answers, setAnswers] = useState<RestoreAnswers | null>(null);
  const [run, setRun] = useState<RestoreRunState>({ phase: "idle" });
  /** This dialog started the run on screen (a failure before it is not this dialog's). */
  const [started, setStarted] = useState(false);
  const [passphraseError, setPassphraseError] = useState<string | null>(null);
  const lastLine = useRef<RunLine | null>(null);

  useEffect(() => {
    let live = true;
    void bridge.state().then((s) => {
      if (live && (s.phase === "stopping" || s.phase === "restoring" || s.phase === "starting")) {
        setRun(s);
        setStarted(true);
      }
    });
    const off = bridge.onUpdate((s) => setRun(s));
    return () => {
      live = false;
      off();
    };
  }, [bridge]);

  const line = runLine(run);
  if (line !== null) lastLine.current = line;
  const plan = choice?.ok === true ? choice.plan : null;
  const pages = plan !== null ? restorePages(plan) : [];

  // A wrong or missing passphrase brings the person back to it; the unpacked backup is kept.
  useEffect(() => {
    if (!started || run.phase !== "failed" || plan === null) return;
    const code = run.error.code;
    if (code !== "wrong_passphrase" && code !== "passphrase_required") return;
    setStarted(false);
    setPassphraseError(restoreErrorText(run.error));
    setPage(Math.max(0, pages.indexOf("passphrase")));
  }, [run, started, plan, pages]);

  const choose = async () => {
    setReading(true);
    try {
      const next = await bridge.chooseBackup();
      if (next === null) return;
      setChoice(next);
      setPage(0);
      if (next.ok) setAnswers(initialAnswers(next.plan));
    } finally {
      setReading(false);
    }
  };

  const cancel = () => {
    bridge.reset();
    onClose();
  };

  const runningNow =
    run.phase === "stopping" || run.phase === "restoring" || run.phase === "starting";
  const failed = started && run.phase === "failed";

  let body;
  let footer;
  if (started && (runningNow || failed || run.phase === "done")) {
    body = <RestoreRun run={run} line={lastLine.current} />;
    footer = failed ? (
      <Button size="sm" onClick={cancel}>
        {S.backup.close}
      </Button>
    ) : null;
  } else if (plan === null || answers === null) {
    body = (
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t.chooseHint}</p>
        {choice !== null && !choice.ok && (
          <div role="alert" className="space-y-2">
            <p className="break-all font-mono text-xs text-fg-muted">{choice.file}</p>
            <p className={`text-sm ${toneInk.danger}`}>{restoreErrorText(choice.error)}</p>
            {isTooNew(choice.error) && (
              <Button size="sm" variant="secondary" onClick={() => void api.checkForUpdates()}>
                {t.checkUpdates}
              </Button>
            )}
          </div>
        )}
        {reading && (
          <p className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
            <Spinner size="xs" label={t.reading} />
            <span aria-hidden>{t.reading}</span>
          </p>
        )}
      </div>
    );
    footer = (
      <>
        <Button size="sm" variant="secondary" onClick={cancel}>
          {S.backup.cancel}
        </Button>
        <Button size="sm" variant="primary" loading={reading} onClick={() => void choose()}>
          {t.choose}
        </Button>
      </>
    );
  } else {
    const current = pages[page] ?? "summary";
    const last = page === pages.length - 1;
    const canNext = current !== "passphrase" || passphraseDone(answers);
    body =
      current === "summary" ? (
        <RestoreSummary file={choice?.file ?? ""} plan={plan} />
      ) : current === "passphrase" ? (
        <RestorePassphrase
          answers={answers}
          error={passphraseError}
          onChange={(next) => {
            setAnswers(next);
            setPassphraseError(null);
          }}
        />
      ) : current === "mapping" ? (
        <RestoreMapping bridge={bridge} plan={plan} answers={answers} onChange={setAnswers} />
      ) : (
        <RestoreConfirm plan={plan} />
      );
    footer = (
      <>
        <Button size="sm" variant="secondary" onClick={cancel}>
          {S.backup.cancel}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => (page === 0 ? void choose() : setPage(page - 1))}
        >
          {page === 0 ? t.choose : S.backup.back}
        </Button>
        <Button
          size="sm"
          variant={last ? "danger" : "primary"}
          disabled={!canNext}
          onClick={() => {
            if (!last) {
              setPage(page + 1);
              return;
            }
            lastLine.current = null;
            setStarted(true);
            setRun({ phase: "stopping" });
            bridge.start(startRequestOf(plan, answers));
          }}
        >
          {last ? t.start : S.backup.next}
        </Button>
      </>
    );
  }

  return (
    <Modal
      open
      title={started && runningNow ? t.progressTitle : failed ? t.failed : t.title}
      onClose={runningNow ? () => undefined : cancel}
      widthClass="sm:max-w-xl"
      footer={footer}
    >
      {body}
    </Modal>
  );
}

export function RestoreSummary({ file, plan }: { file: string; plan: RestorePlanView }) {
  const t = S.backup.wizard;
  return (
    <div className="space-y-3">
      <p className="break-all font-mono text-xs text-fg-muted">{file}</p>
      <KeyValue size="sm">
        <KeyValueRow label={t.createdAt}>{formatDateTime(plan.createdAt)}</KeyValueRow>
        <KeyValueRow label={t.source}>
          {formatSystem(plan.source.os, plan.source.arch)}
          <span className="block break-all font-mono text-xs text-fg-muted">
            {plan.source.root}
          </span>
        </KeyValueRow>
        <KeyValueRow label={t.version}>{plan.version}</KeyValueRow>
        <KeyValueRow label={t.contents}>
          {S.backup.counts(plan.counts.projects, plan.counts.agents, plan.counts.sessions)}
        </KeyValueRow>
        <KeyValueRow label={t.size}>{formatSize(plan.bytes)}</KeyValueRow>
        <KeyValueRow label={t.secrets}>
          {plan.secrets ? t.secretsCarried : t.secretsNone}
        </KeyValueRow>
      </KeyValue>
      {plan.versionDiffers && (
        <p className="text-xs text-fg-muted">{t.versionDiffers(plan.version, plan.appVersion)}</p>
      )}
    </div>
  );
}

function RestorePassphrase({
  answers,
  error,
  onChange,
}: {
  answers: RestoreAnswers;
  error: string | null;
  onChange: (next: RestoreAnswers) => void;
}) {
  const t = S.backup.wizard;
  return (
    <div className="space-y-4">
      <PasswordInput
        size="sm"
        label={t.passphraseTitle}
        hint={t.passphraseHint}
        autoComplete="off"
        value={answers.passphrase}
        disabled={answers.skipSecrets}
        error={error ?? undefined}
        onChange={(e) => onChange({ ...answers, passphrase: e.target.value })}
      />
      <Checkbox
        size="sm"
        checked={answers.skipSecrets}
        onChange={(on) => onChange({ ...answers, skipSecrets: on })}
        label={t.skipSecrets}
        hint={t.skipSecretsHint}
      />
    </div>
  );
}

export function RestoreMapping({
  bridge,
  plan,
  answers,
  onChange,
}: {
  bridge: Pick<RestoreBridge, "chooseFolder">;
  plan: RestorePlanView;
  answers: RestoreAnswers;
  onChange: (next: RestoreAnswers) => void;
}) {
  const t = S.backup.wizard;
  const place = (from: string, to: string) =>
    onChange({ ...answers, places: { ...answers.places, [from]: to } });
  const pick = async (from: string) => {
    const current = answers.places[from] ?? "";
    const folder = await bridge.chooseFolder(current !== "" ? { defaultPath: current } : {});
    if (folder) place(from, folder);
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-fg-muted">{t.mappingHint}</p>
      <SettingsGroup title={t.mappingTitle}>
        {plan.workspaces.map((ws) => (
          <div key={ws.from} className="space-y-1.5 py-2">
            <p className="truncate font-mono text-xs text-fg-muted">
              {ws.from}
              {ws.packed && <span className="ml-3 font-sans text-fg-subtle">{t.packed}</span>}
            </p>
            <div className="flex min-w-0 items-center gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  size="sm"
                  className="font-mono"
                  aria-label={ws.from}
                  placeholder={t.leaveOut}
                  value={answers.places[ws.from] ?? ""}
                  onChange={(e) => place(ws.from, e.target.value)}
                />
              </div>
              <Button size="sm" variant="secondary" onClick={() => void pick(ws.from)}>
                {S.backup.dialog.chooseFolder}
              </Button>
            </div>
          </div>
        ))}
      </SettingsGroup>
      {plan.workspaces.some((ws) => ws.packed) && (
        <p className="text-xs text-fg-subtle">{t.packedHint}</p>
      )}
    </div>
  );
}

function RestoreConfirm({ plan }: { plan: RestorePlanView }) {
  const t = S.backup.wizard;
  return (
    <div className="space-y-3 text-sm">
      {plan.existing === "in_use" && plan.aside !== null && <p>{t.confirmInUse(plan.aside)}</p>}
      {plan.existing === "fresh" && <p>{t.confirmFresh}</p>}
      <p className="text-fg-muted">{t.confirmLogout}</p>
    </div>
  );
}

/** The run's step list; `done` marks every step done (the run ended well). */
export function RestoreRun({
  run,
  line,
  done = run.phase === "done",
}: {
  run: RestoreRunState;
  line: RunLine | null;
  done?: boolean;
}) {
  const t = S.backup.wizard;
  const failed = run.phase === "failed";
  const states = runLineStates(done ? null : line, failed);
  if (done) for (const l of RUN_LINES) states[l] = "done";
  return (
    <div className="space-y-4">
      <StepLine
        label={t.progressTitle}
        steps={RUN_LINES.map((l) => ({
          key: l,
          name: t.steps[l],
          state: states[l],
          ...(failed && states[l] === "failed" ? { detail: restoreErrorText(run.error) } : {}),
          ...(l === "unpack" &&
          run.phase === "restoring" &&
          run.step === "unpack" &&
          run.totalBytes !== undefined &&
          run.totalBytes > 0
            ? {
                detail: (
                  <TransferProgress
                    size="xs"
                    label={t.steps.unpack}
                    amount={S.backup.dialog.amount(
                      formatSize(run.bytesRead ?? 0),
                      formatSize(run.totalBytes),
                    )}
                    value={Math.min(run.bytesRead ?? 0, run.totalBytes)}
                    max={run.totalBytes}
                  />
                ),
              }
            : {}),
        }))}
      />
    </div>
  );
}
