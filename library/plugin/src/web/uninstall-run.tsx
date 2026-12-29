/**
 * An uninstall in one dialog: the question, then its steps, its log, and a Retry that goes on at
 * the step that failed; for one Agent, or for the server and all its Agents. The dialog stays while
 * it runs: it is short, and there would be no way back to it.
 */
import { useId, useState, type ReactNode } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { RotateCcwIcon } from "lucide-react";
import type { Failure } from "@prismshadow/penguin-web/internal";
import { S, apiErrorText, failureWords } from "@prismshadow/penguin-web/internal";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { logText, type RunLogLine } from "./install-run";
import { InstallIcon } from "./plugin-install-flow";
import { RunLog, RunSteps, type RunStepState } from "./run-parts";

/** One step of the run: its name, and the work, which says why when it fails. */
export interface UninstallStep {
  key: string;
  name: string;
  /** Runs the step; `log` writes a line of the run's log. Null once done, else why not. */
  run: (log: (line: string) => void) => Promise<string | null>;
}

export interface UninstallRunDialogProps extends DialogPresenceProps {
  title: string;
  icon: ReactNode;
  iconSize: number;
  /** The confirmation: what goes, what stays, and its choices. */
  body: ReactNode;
  /** What it reaches, in every title and on the button: one Agent, or the server and all of them. */
  scope: "agent" | "server";
  confirmDisabled?: boolean;
  /** The steps the confirmed choices come to, read when the reader confirms. */
  plan: () => UninstallStep[];
  onClose: () => void;
}

type Phase = "confirm" | "running" | "failed" | "done";

export function UninstallRunDialog(props: UninstallRunDialogProps) {
  const words = S.plugins.uninstallRun;
  const { title: name, scope } = props;
  const [phase, setPhase] = useState<Phase>("confirm");
  const [steps, setSteps] = useState<readonly UninstallStep[]>([]);
  const [at, setAt] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [log, setLog] = useState<readonly RunLogLine[]>([]);
  const nameId = useId();

  const write = (text: string) => setLog((l) => [...l, { at: Date.now(), text }]);

  const runFrom = async (plan: readonly UninstallStep[], from: number) => {
    setPhase("running");
    setFailure(null);
    for (let i = from; i < plan.length; i++) {
      const step = plan[i]!;
      setAt(i);
      let why: string | null;
      try {
        why = await step.run(write);
      } catch (e) {
        why = apiErrorText(e);
      }
      if (why !== null) {
        write(words.log.failed(step.name, why));
        setFailure({ text: why, report: null });
        setPhase("failed");
        return;
      }
    }
    setAt(plan.length);
    write(words.doneTitle(name, scope));
    setPhase("done");
  };

  const confirm = () => {
    const plan = props.plan();
    setSteps(plan);
    write(words.runningTitle(name, scope));
    void runFrom(plan, 0);
  };
  const retry = () => {
    write(words.log.retry(steps[at]?.name ?? ""));
    void runFrom(steps, at);
  };

  const running = phase === "running";
  const close = () => {
    if (!running) props.onClose();
  };
  const mark =
    phase === "done" ? "done" : running ? "running" : phase === "failed" ? "failed" : null;

  return (
    <Dialog
      open={props.open ?? true}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      {...(props.onOpenChangeComplete !== undefined
        ? { onOpenChangeComplete: props.onOpenChangeComplete }
        : {})}
    >
      {/* One name throughout (the hidden span); the title says where the run stands. */}
      <DialogContent showCloseButton={!running} aria-labelledby={nameId} className="sm:max-w-md">
        <span id={nameId} hidden>
          {words.flowTitle(name, scope)}
        </span>
        <DialogHeader className="flex-row items-center gap-3">
          <InstallIcon icon={props.icon} size={props.iconSize} mark={mark} />
          <DialogTitle className="min-w-0 flex-1 break-words">
            {phase === "confirm"
              ? words.flowTitle(name, scope)
              : phase === "done"
                ? words.doneTitle(name, scope)
                : phase === "failed"
                  ? words.failedTitle(name, scope)
                  : words.runningTitle(name, scope)}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          {phase === "confirm" ? (
            <div className="flex flex-col gap-3 text-sm text-muted-foreground">{props.body}</div>
          ) : (
            <section className="flex flex-col gap-3 text-sm" role="status">
              <RunSteps
                label={words.stepsLabel}
                steps={steps.map((step, i) => {
                  const state: RunStepState =
                    i < at
                      ? "done"
                      : i > at
                        ? "pending"
                        : phase === "failed"
                          ? "failed"
                          : "current";
                  return {
                    key: step.key,
                    name: step.name,
                    state,
                    ...(state === "failed" && failure !== null
                      ? { detail: failureWords(failure) }
                      : {}),
                  };
                })}
              />
              <RunLog
                lines={logText(log)}
                running={running}
                toggleLabel={S.plugins.run.showLog}
                copyLabel={S.plugins.run.copyLog}
                logLabel={words.logLabel}
              />
            </section>
          )}
        </DialogBody>
        <DialogFooter>
          {phase === "confirm" && (
            <>
              <Button variant="outline" onClick={close}>
                {S.common.cancel}
              </Button>
              <Button
                variant="destructive"
                disabled={props.confirmDisabled === true}
                onClick={confirm}
              >
                {scope === "server" ? words.fromServer : words.fromAgent}
              </Button>
            </>
          )}
          {running && (
            <Button variant="outline" disabled>
              <Spinner />
              {scope === "server" ? words.running : words.removing}
            </Button>
          )}
          {phase === "failed" && (
            <>
              <Button variant="outline" onClick={close}>
                {S.common.close}
              </Button>
              <Button onClick={retry}>
                <RotateCcwIcon aria-hidden />
                {S.common.retry}
              </Button>
            </>
          )}
          {phase === "done" && <Button onClick={close}>{S.plugins.installModel.finish}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
