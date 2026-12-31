/**
 * An uninstall as one run, in the dialog the install guide uses:
 * the confirmation — what goes and what stays — then, once confirmed, the same step line the
 * install draws, its steps in the install's reverse order (off the Agent, then out of the plugin
 * library), its log folded behind Show log, a failure marked at its step with why, and Retry
 * picking the run up at that step. Both uninstalls use it: one Agent's (the plugin's detail) and
 * the server's (an admin's, off every Agent there and out of the library in one request).
 *
 * The dialog stays while the run goes: there is nothing to come back to once it is closed, and an
 * uninstall is short.
 */
import { useRef, useState, type ReactNode } from "react";
import {
  Button,
  CloseButton,
  FailureText,
  LogFold,
  Modal,
  StepLine,
  type Failure,
} from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { logText, type RunLogLine } from "./install-run";
import { InstallIcon } from "./plugin-install-flow";

/** One step of the run: its name, and the work, which says why when it fails. */
export interface UninstallStep {
  key: string;
  name: string;
  /** Runs the step; `log` writes a line of the run's log. Null once done, else why not. */
  run: (log: (line: string) => void) => Promise<string | null>;
}

export interface UninstallRunDialogProps {
  title: string;
  icon: ReactNode;
  iconSize: number;
  /** The confirmation: what goes, what stays, and its choices. */
  body: ReactNode;
  scope: "agent" | "server";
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
  const title = words.flowTitle(props.title, props.scope);
  const runningTitle = words.runningTitle(props.title, props.scope);
  const doneTitle = words.doneTitle(props.title, props.scope);
  const [phase, setPhase] = useState<Phase>("confirm");
  const [steps, setSteps] = useState<readonly UninstallStep[]>([]);
  const [at, setAt] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [log, setLog] = useState<readonly RunLogLine[]>([]);
  const finished = useRef(false);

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
    write(doneTitle);
    if (!finished.current) {
      finished.current = true;
      props.onFinished?.();
    }
    setPhase("done");
  };

  const confirm = () => {
    const plan = props.plan();
    setSteps(plan);
    write(runningTitle);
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
    <Modal open headerless title={title} onClose={close}>
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <InstallIcon icon={props.icon} size={props.iconSize} mark={mark} />
          <h2 className="min-w-0 flex-1 self-center text-balance break-words text-base font-semibold text-fg">
            {phase === "confirm"
              ? title
              : phase === "done"
                ? doneTitle
                : phase === "failed"
                  ? words.failedTitle(props.title, props.scope)
                  : runningTitle}
          </h2>
          {!running && <CloseButton onClose={close} />}
        </div>
        {phase === "confirm" ? (
          <div className="space-y-2 text-sm text-fg-muted">{props.body}</div>
        ) : (
          <section className="space-y-3 text-sm" role="status">
            <StepLine
              label={words.stepsLabel}
              steps={steps.map((step, i) => {
                const state =
                  i < at
                    ? ("done" as const)
                    : i > at
                      ? ("pending" as const)
                      : phase === "failed"
                        ? ("failed" as const)
                        : ("current" as const);
                return {
                  key: step.key,
                  name: step.name,
                  state,
                  ...(state === "failed" && failure !== null
                    ? {
                        detail: (
                          <span className="whitespace-pre-line text-fg-muted">
                            <FailureText failure={failure} />
                          </span>
                        ),
                      }
                    : {}),
                };
              })}
            />
            <LogFold
              className="border-t border-line-muted pt-2"
              lines={logText(log)}
              running={running}
              toggleLabel={S.plugins.run.showLog}
              copyLabel={S.plugins.run.copyLog}
              logLabel={words.logLabel}
            />
          </section>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-muted pt-3">
          {phase === "confirm" && (
            <>
              <Button size="sm" variant="ghost" onClick={close}>
                {S.common.cancel}
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={props.confirmDisabled === true}
                onClick={confirm}
              >
                {props.scope === "server" ? words.fromServer : words.fromAgent}
              </Button>
            </>
          )}
          {running && (
            <Button size="sm" variant="secondary" disabled>
              {props.scope === "server" ? words.running : words.removing}
            </Button>
          )}
          {phase === "failed" && (
            <>
              <Button size="sm" variant="ghost" onClick={close}>
                {S.common.close}
              </Button>
              <Button size="sm" variant="primary" onClick={retry}>
                {S.common.retry}
              </Button>
            </>
          )}
          {phase === "done" && (
            <Button size="sm" variant="primary" onClick={close}>
              {S.plugins.installModel.finish}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
