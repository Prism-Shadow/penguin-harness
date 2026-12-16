/**
 * The market's install sheet: one surface from "what will be installed" to "it is ready", the way
 * a phone installs an app. The plugin's icon and name lead; once the install starts, one staged
 * bar (install-bar.tsx) stands under them with a sentence saying what is happening now, and the
 * sheet's body is whatever the person can do at that moment: start it, wait, try again, choose
 * the Agents that use it, or finish.
 *
 * The bar shows only an install this sheet is running or ran. Before it starts there is none,
 * and a plugin that was already on the server opens straight on its Agents with no bar either.
 * The plan (which stages this install has) is taken when the sheet opens and kept, so the stages
 * the server finished stay on the bar while the person chooses Agents.
 *
 * Closing the sheet never stops a server install: the request runs on, the card keeps the same
 * bar at its own size, and reopening the sheet shows where it stands. A server install cannot be
 * cancelled, which the running step says.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Fold,
  FoldContent,
  FoldTrigger,
  MetaLine,
  MetaLineItem,
  Skeleton,
  Spinner,
  StatusIcon,
  cn,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import type { Failure } from "@prismshadow/penguin-ui";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { S, failureWords } from "@prismshadow/penguin-web/internal";
import { InstallProgress } from "./install-bar";
import { usePresence, useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
import {
  installAmount,
  installStepWords,
  type DownloadProgress,
  type InstallPhase,
  type InstallStep,
} from "./install-progress";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** What the server step is for this plugin and this reader. */
export type ServerStep =
  /** On the server already (or, for a module, running for this Project). */
  | "done"
  /** Not on the server: an admin installs it. */
  | "install"
  /** A server module the build ships, not run by this Project yet: an admin enables it. */
  | "enable"
  /** Not on the server, with Agent content or unread contents: a member asks an admin. */
  | "ask"
  /** Not on the server, server modules alone: a member cannot act. */
  | "held"
  /** Listed, but the selected machine has not reported a running module. */
  | "unavailable";

/** A server install that failed: why, and where the server's reports stood when it did. */
export interface InstallFailure {
  /** The words and, for a failure rather than a refusal, the report they offer. */
  failure: Failure;
  stage: InstallStage | null;
  progress: DownloadProgress | null;
}

export interface InstallFlowProps extends DialogPresenceProps {
  /** The plugin's display name. */
  title: string;
  icon: ReactNode;
  /** The icon's edge in px: the box its marks sit on. */
  iconSize: number;
  /** The plugin's one-line description, shown before the install starts. */
  description?: string | undefined;
  version?: string | undefined;
  /** Two steps for a plugin with Agent content, one for server modules alone. */
  steps: 1 | 2;
  /** The stages this install has, for this plugin and this reader (install-progress.ts). */
  plan: readonly InstallStep[];
  /** A published listing may omit the package contents until its archive is opened. */
  contentsKnown: boolean;
  server: ServerStep;
  /** A shipped hybrid can install its Agent content under the existing module-request policy. */
  agentPackageAvailable?: boolean;
  moduleStatus?: string;
  /** The server step is running here. */
  busy: boolean;
  /** Another plugin's server change is running: one at a time. */
  blocked: boolean;
  /** The install is written for another machine, which takes it from this server. */
  remote?: boolean;
  progress?: DownloadProgress | null;
  stage?: InstallStage | null;
  /** The last server install of this plugin failed. */
  failure?: InstallFailure | null;
  onDismissFailure?: () => void;
  onOpenSources?: () => void;
  onConfigureWithAi?: () => void;
  onImportFile?: () => void;
  /** Installs (or, for `enable`, enables) it on the server. */
  onServer: () => void;
  /** Opens the existing administrator confirmation for this server. */
  onRemoveServer?: () => void;
  machineLabel?: string;
  /** Asks an admin to install it on the server (a member). */
  onAsk: () => Promise<void>;
  /** Step 2's body: the Agents. Null while the server's copy is not read yet. */
  agents: ReactNode | null;
  /** The Agents the plugin was added to while this sheet was open, by name. */
  added?: readonly string[];
  /** What to do with the plugin once it is ready: open its app, or start its example. */
  next?: { label: string; onClick: () => void } | null;
  onClose: () => void;
}

export function InstallFlow(props: InstallFlowProps) {
  const words = S.plugins.installModel;
  const serverDone = props.server === "done";
  const canInstallAgents = props.steps === 2 && (serverDone || props.agentPackageAvailable);
  const [selected, setStep] = useState<1 | 2>(
    canInstallAgents && (serverDone || props.server === "held") ? 2 : 1,
  );
  const step = canInstallAgents ? selected : 1;
  const [asked, setAsked] = useState(false);
  const [asking, setAsking] = useState(false);
  // The stages as they were when the sheet opened: the server's stay on the bar once finished.
  const [plan] = useState(props.plan);
  /** This sheet runs, or ran, the server's part: the bar is its record. */
  const ranServer = plan.some((stage) => stage !== "agents");
  // Back on the Agents after a first one was added, to add another.
  const [addingMore, setAddingMore] = useState(false);
  // The server step completing moves the flow on by itself.
  useEffect(() => {
    if (serverDone && props.steps === 2) setStep(2);
  }, [serverDone, props.steps]);

  const ask = async () => {
    setAsking(true);
    try {
      await props.onAsk();
      setAsked(true);
    } catch {
      // The caller has said why (a toast); the step stays as it was, to try again.
    } finally {
      setAsking(false);
    }
  };

  const added = props.added ?? [];
  const failed = props.failure != null && !props.busy;
  /** The install this sheet ran is complete: the server's part, and an Agent where it has one. */
  const finished =
    ranServer &&
    serverDone &&
    !props.busy &&
    (props.steps === 1 || (added.length > 0 && !addingMore));
  const phase: InstallPhase = props.busy
    ? "running"
    : failed
      ? "failed"
      : finished
        ? "done"
        : serverDone && props.steps === 2
          ? "agents"
          : "before";
  const showBar = ranServer && phase !== "before";
  const sentence = installStepWords(props.progress, props.stage, false, props.remote === true);
  const amount = installAmount(props.progress);
  const mark = failed && ranServer ? "failed" : finished ? "done" : props.busy ? "running" : null;

  const close = <Button onClick={props.onClose}>{words.finish}</Button>;
  const serverAction = props.server === "install" || props.server === "enable";

  return (
    <Dialog
      open={props.open ?? true}
      onOpenChangeComplete={props.onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        className="sm:max-h-[min(70dvh,44rem)] sm:max-w-md"
        aria-label={words.flowTitle(props.title)}
      >
        <DialogHeader className="flex-row items-center gap-3 pe-8">
          <InstallIcon icon={props.icon} size={props.iconSize} mark={mark} />
          <div className="flex min-w-0 flex-col gap-1">
            <DialogTitle className="break-words">{props.title}</DialogTitle>
            <DialogDescription render={<div />}>
              <MetaLine>
                {props.version !== undefined && (
                  <MetaLineItem className="font-mono">v{props.version}</MetaLineItem>
                )}
                <MetaLineItem>{props.machineLabel ?? words.thisServer}</MetaLineItem>
              </MetaLine>
            </DialogDescription>
          </div>
        </DialogHeader>

        {showBar && (
          <div className="flex flex-col gap-2" role="status">
            <InstallProgress
              plan={plan}
              phase={phase}
              stage={props.failure?.stage ?? props.stage}
              progress={props.failure?.progress ?? props.progress}
              label={words.progressLabel(props.title)}
              valueText={props.busy ? sentence : undefined}
            />
            {props.busy && (
              <p className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 break-words">{sentence}</span>
                {amount !== null && (
                  <span className="shrink-0 tabular-nums text-muted-foreground">{amount}</span>
                )}
              </p>
            )}
          </div>
        )}

        {finished ? (
          <>
            <div className="flex flex-col gap-1 text-sm">
              <h3 className="font-medium">{words.doneTitle(props.title)}</h3>
              <p className="break-words text-muted-foreground">
                {props.steps === 2
                  ? words.doneAgents(added.join(S.todo.listSeparator))
                  : props.server === "done" && plan.includes("check")
                    ? words.doneService
                    : words.projectReady}
              </p>
            </div>
            <DialogFooter>
              {props.steps === 2 && (
                <Button variant="ghost" className="sm:me-auto" onClick={() => setAddingMore(true)}>
                  {words.addAnother}
                </Button>
              )}
              {props.next != null ? (
                <>
                  <Button variant="outline" onClick={props.onClose}>
                    {words.finish}
                  </Button>
                  <Button onClick={props.next.onClick}>{props.next.label}</Button>
                </>
              ) : (
                close
              )}
            </DialogFooter>
          </>
        ) : step === 1 ? (
          <>
            {props.busy ? (
              <p className="text-xs text-muted-foreground">{words.noCancel}</p>
            ) : failed ? (
              <Alert variant="warning" data-testid="install-failure">
                <TriangleAlertIcon />
                <AlertTitle>{words.failedTitle(props.title)}</AlertTitle>
                <AlertDescription className="flex flex-col gap-1.5">
                  <p className="break-words">{failureWords(props.failure!.failure)}</p>
                  <p>{words.failedHelp}</p>
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {props.onOpenSources !== undefined && (
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto px-0"
                        onClick={props.onOpenSources}
                      >
                        {words.sourcesSettings}
                      </Button>
                    )}
                    {props.onConfigureWithAi !== undefined && (
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto px-0"
                        onClick={props.onConfigureWithAi}
                      >
                        {words.configureWithAi}
                      </Button>
                    )}
                    {props.onImportFile !== undefined && (
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto px-0"
                        onClick={props.onImportFile}
                      >
                        {words.importFromFile}
                      </Button>
                    )}
                  </span>
                </AlertDescription>
              </Alert>
            ) : (
              <div className="flex flex-col gap-1 text-sm">
                {(serverDone || props.server === "ask") && (
                  <h3 className="font-medium">
                    {serverDone ? words.ready : asked ? words.askedTitle : words.askTitle}
                  </h3>
                )}
                {serverAction && props.description && (
                  <p className="break-words">{props.description}</p>
                )}
                <p className="break-words text-muted-foreground">
                  {props.server === "install" &&
                    (props.steps === 2
                      ? words.prepareForAgents
                      : props.contentsKnown
                        ? words.prepareService
                        : words.preparePackage)}
                  {props.server === "enable" && words.projectServiceHelp}
                  {props.server === "ask" && (asked ? words.asked : words.askBody)}
                  {props.server === "held" && words.adminOnly}
                  {props.server === "unavailable" && props.moduleStatus}
                  {serverDone &&
                    (props.agentPackageAvailable
                      ? words.projectReady
                      : words.serverDone(props.title))}
                </p>
              </div>
            )}

            {serverAction && !props.busy && !failed && (
              <Fold>
                <FoldTrigger size="xs" className="text-muted-foreground">
                  {words.installDetails}
                </FoldTrigger>
                <FoldContent>
                  <p className="pt-1 text-xs text-muted-foreground">
                    {S.plugins.applyConfirmWarning(true)}
                  </p>
                </FoldContent>
              </Fold>
            )}

            <DialogFooter>
              {props.busy && (
                <Button variant="outline" onClick={props.onClose}>
                  {words.background}
                </Button>
              )}
              {failed && props.onDismissFailure !== undefined && (
                <Button variant="ghost" onClick={props.onDismissFailure}>
                  {words.dismiss}
                </Button>
              )}
              {serverDone && props.onRemoveServer && (
                <Button
                  variant="ghost"
                  disabled={props.busy || props.blocked}
                  onClick={props.onRemoveServer}
                >
                  {words.uninstallServer}
                </Button>
              )}
              {canInstallAgents && !props.busy && (
                <Button variant={serverDone ? "default" : "outline"} onClick={() => setStep(2)}>
                  {words.toAgents}
                </Button>
              )}
              {serverAction && !props.busy && (
                <Button disabled={props.blocked} onClick={props.onServer}>
                  {failed
                    ? S.common.retry
                    : props.server === "enable"
                      ? words.enableNow
                      : S.skills.install}
                </Button>
              )}
              {props.server === "ask" && !asked && (
                <Button disabled={asking} aria-busy={asking} onClick={() => void ask()}>
                  {asking && <Spinner data-icon="inline-start" />}
                  {words.askAdmin}
                </Button>
              )}
              {((serverDone && props.steps === 1) ||
                asked ||
                (!canInstallAgents &&
                  (props.server === "held" || props.server === "unavailable"))) &&
                close}
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1 text-sm">
              <h3 className="font-medium">{words.chooseAgent}</h3>
              <p className="text-muted-foreground">
                {ranServer && added.length === 0 ? words.chooseAfterInstall : words.chooseAgentHelp}
              </p>
            </div>
            {!serverDone && props.moduleStatus && (
              <p className="text-xs text-muted-foreground">{props.moduleStatus}</p>
            )}
            {/* The one scroller: the plugin's header and the buttons stay where they are. */}
            <DialogBody>
              {props.agents ?? (
                <div className="flex flex-col gap-2" aria-busy>
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              )}
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost" className="sm:me-auto" onClick={() => setStep(1)}>
                {words.backToServer}
              </Button>
              {ranServer &&
                (added.length === 0 ? (
                  <Button variant="outline" onClick={props.onClose}>
                    {words.chooseLater}
                  </Button>
                ) : (
                  <Button onClick={() => setAddingMore(false)}>{words.finish}</Button>
                ))}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The plugin's icon while it installs: dimmed while the install runs, with the kit's status icon
 * on its corner — running, a warning when it failed, success when it is ready. The mark overhangs
 * the icon, so the header's layout is the same in every state.
 */
function InstallIcon({
  icon,
  size,
  mark,
}: {
  icon: ReactNode;
  size: number;
  mark: "running" | "failed" | "done" | null;
}) {
  return (
    <span className="relative flex shrink-0" style={{ width: size, height: size }}>
      <span
        className={cn(
          "flex transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
          mark === "running" && "opacity-50",
        )}
      >
        {icon}
      </span>
      <InstallMark mark={mark} />
    </span>
  );
}

/** The corner mark fades in, one state gives way to the next with a fade, and it fades out. */
function InstallMark({ mark }: { mark: "running" | "failed" | "done" | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef(mark ?? "running");
  if (mark !== null) last.current = mark;
  const shown = last.current;
  const mounted = usePresence(ref, mark !== null);
  useSwapFade(ref, shown);
  if (!mounted) return null;
  return (
    <span ref={ref} className="absolute -start-1.5 -top-1.5 flex rounded-full bg-background">
      <StatusIcon
        status={shown === "running" ? "running" : shown === "failed" ? "warning" : "success"}
        className="size-4"
      />
    </span>
  );
}

/**
 * Why a server install failed, as a note under the plugin's row card, with what to do next
 * instead of a dead end: another registry or mirror in Plugin Sources, or a zip import (an
 * admin's). Warning ink with its mark, never red text; it stays until dismissed or the next
 * attempt.
 */
export function InstallFailureNote({
  failure,
  onOpenSources,
  onConfigureWithAi,
  onImportFile,
  onDismiss,
}: {
  failure: Failure;
  onOpenSources?: (() => void) | undefined;
  onConfigureWithAi?: (() => void) | undefined;
  onImportFile?: (() => void) | undefined;
  onDismiss?: (() => void) | undefined;
}) {
  const words = S.plugins.installModel;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1" data-testid="install-failure">
      <span className="inline-flex min-w-0 items-baseline gap-1 text-warning">
        <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0 self-center" />
        <span className="min-w-0 break-words">
          {failureWords({ ...failure, text: words.failedNote(failure.text) })}
        </span>
      </span>
      {onOpenSources !== undefined && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onOpenSources}>
          {words.sourcesSettings}
        </Button>
      )}
      {onConfigureWithAi !== undefined && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onConfigureWithAi}>
          {words.configureWithAi}
        </Button>
      )}
      {onImportFile !== undefined && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onImportFile}>
          {words.importFromFile}
        </Button>
      )}
      {onDismiss !== undefined && (
        <Button variant="link" size="sm" className="h-auto px-0" onClick={onDismiss}>
          {words.dismiss}
        </Button>
      )}
    </span>
  );
}
