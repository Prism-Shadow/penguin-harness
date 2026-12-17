/**
 * An uninstall as one run, in the dialog the install guide uses (06 「插件库页」, 2026-12-09):
 * the confirmation — what goes and what stays — then, once confirmed, the same step line the
 * install draws, its steps in the install's reverse order (off the Agent, then out of the plugin
 * library), its log folded behind Show log, a failure marked at its step with why, and Retry
 * picking the run up at that step. Both uninstalls use it: one Agent's (the plugin's detail) and
 * the server's (an admin's, off every Agent there and out of the library in one request).
 *
 * Drawn in the kit's parts: a `Dialog` with the plugin's icon beside its title, the confirmation
 * or the run (run-parts.tsx) in its body, the actions in its footer. The dialog stays while the
 * run goes — no close button, Escape does nothing — since there is nothing to come back to once
 * it is closed, and an uninstall is short.
 */
import { useId, useRef, useState, type ReactNode } from "react";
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
import type { Failure } from "@prismshadow/penguin-ui";
import { S, failureWords } from "@prismshadow/penguin-web/internal";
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
  confirmLabel: string;
  confirmDisabled?: boolean;
  /** The steps the confirmed choices come to, read when the reader confirms. */
  plan: () => UninstallStep[];
  /** The run ended well; once, before the done page shows. */
  onFinished?: () => void;
  onClose: () => void;
}

type Phase = "confirm" | "running" | "failed" | "done";

export function UninstallRunDialog(props: UninstallRunDialogProps) {
  const words = S.plugins.uninstallRun;
  const [phase, setPhase] = useState<Phase>("confirm");
  const [steps, setSteps] = useState<readonly UninstallStep[]>([]);
  const [at, setAt] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [log, setLog] = useState<readonly RunLogLine[]>([]);
  const finished = useRef(false);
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
        why = e instanceof Error ? e.message : String(e);
      }
      if (why !== null) {
        write(words.log.failed(step.name, why));
        setFailure({ text: why, report: null });
        setPhase("failed");
        return;
      }
    }
    setAt(plan.length);
    write(words.log.done);
    if (!finished.current) {
      finished.current = true;
      props.onFinished?.();
    }
    setPhase("done");
  };

  const confirm = () => {
    const plan = props.plan();
    setSteps(plan);
    write(words.log.start(props.title));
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
      {/* Named 「卸载 <plugin>」 throughout (the hidden span); the title says where the run stands. */}
      <DialogContent showCloseButton={!running} aria-labelledby={nameId} className="sm:max-w-md">
        <span id={nameId} hidden>
          {words.flowTitle(props.title)}
        </span>
        <DialogHeader className="flex-row items-center gap-3">
          <InstallIcon icon={props.icon} size={props.iconSize} mark={mark} />
          <DialogTitle className="min-w-0 flex-1 break-words">
            {phase === "confirm"
              ? words.confirmTitle(props.title)
              : phase === "done"
                ? words.doneTitle(props.title)
                : phase === "failed"
                  ? words.failedTitle(props.title)
                  : words.runningTitle(props.title)}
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
                {props.confirmLabel}
              </Button>
            </>
          )}
          {running && (
            <Button variant="outline" disabled>
              <Spinner />
              {words.running}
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
