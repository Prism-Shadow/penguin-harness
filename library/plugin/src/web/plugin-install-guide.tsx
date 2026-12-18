/**
 * The install guide (06, plugin library): the market's Install opens it on one page, set out the way a
 * phone's app store sets out an app — then the same dialog runs the install to its end:
 *
 * 1. **The plugin** — its icon, name and publisher, one compact source line (plugin-source.tsx),
 *    its short description, one muted line of what it adds once that is known, and where it goes:
 *    one Agent, the General Agent to start with (install-history.ts), changed by
 *    opening the list of Agents — one choice, an Agent that has it already shown and fixed, and
 *    "New blank Agent" last, which the install creates (blank-agent.ts). The location follows the
 *    default until a choice is made: opened while this server's Agents are still being read, it
 *    says it is loading and Install waits, so the install never runs the server's part alone and
 *    leaves the plugin on no Agent, to be installed a second time (2026-12-16). A plugin that runs a
 *    stdio MCP server says here what it runs where, so pressing Install is the consent. A plugin
 *    known to carry server modules alone has no location; a market package not read yet has
 *    one, since most carry something for Agents. A member facing a plugin an admin must put on
 *    the server first asks an admin here.
 * 2. **Install** — one run, from the one press of Install to Open (2026-12-09, "make the install
 *    one line"): the server's part when the plugin is not there yet, the library reading it, the
 *    chosen Agent (or its creation), then the plugin's apps. The icon shows progress, a checklist
 *    marks the current step, and the run's log stays folded underneath until asked (install-run.ts,
 *    use-install-run.ts). A failed step says why, and Retry picks the run up there.
 *    Once complete, the same page offers Open (the plugin's app or a chat) and Finish.
 *
 * Closing the dialog never stops an install: the caller keeps the guide mounted while it runs
 * (`onRunningChange`), so the run goes on to its end, and opening the guide again shows where it
 * stands. Cancel does (2026-12-15): until a commit step — the server re-assembling, enabling a
 * shipped module, handing the plugin to a machine — the footer's Cancel stops the run and undoes
 * what it did (use-install-run.ts). Past one, it is the plain words "Finishing…".
 */
import { useEffect, useId, useState, type ReactNode } from "react";

import {
  AgentAvatar,
  Button,
  CloseButton,
  FailureText,
  GlyphIcon,
  ICON_SIZE,
  ICONS,
  IconProgress,
  LogFold,
  Modal,
  Radio,
  StepLine,
} from "@prismshadow/penguin-ui";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";
import { installReading, type DownloadProgress } from "./install-progress";
import {
  logText,
  NEW_AGENT,
  planRun,
  stepName,
  type RunLogLine,
  type RunStep,
} from "./install-run";
import { InstallIcon, type InstallFailure, type ServerStep } from "./plugin-install-flow";
import {
  useInstallRun,
  type AppPrepared,
  type ServerCancel,
  type ServerOutcome,
  type UndoneAgent,
} from "./use-install-run";

/** What the plugin adds, counted; null while a market package has not been downloaded. */
export interface GuideAdds {
  skills: number;
  apps: number;
  tools: number;
  hooks: number;
  module: boolean;
}

/** One Agent the location offers. */
export interface GuideTarget {
  key: string;
  agentId: string;
  name: string;
  /** The machine it lives on, by alias; null for this server. */
  machine: string | null;
  avatarSrc?: string | undefined;
  /** It carries the whole plugin already: shown, and not a choice. */
  installed: boolean;
  /** Why it cannot take the plugin right now (out of reach, installs unread); null when it can. */
  held: string | null;
}

/** The guide's pages, in order: the plugin with its location, then the run. */
export type GuideStep = "about" | "installing";

export interface InstallGuideProps {
  /** Whether the dialog is on screen; the guide may stay mounted behind it while it installs. */
  open: boolean;
  title: string;
  icon: ReactNode;
  iconSize: number;
  description?: string | undefined;
  version?: string | undefined;
  publisher?: string | undefined;
  /** The machine the plugin comes from; absent for this server. */
  machineLabel?: string | undefined;
  /** Where the plugin comes from, and its version: one line under its name (plugin-source.tsx). */
  source?: ReactNode;
  adds: GuideAdds | null;
  /** The plugin has, or may have, something for Agents: the guide asks where it goes. */
  forAgents: boolean;
  /** What the package carries as far as anyone has read it: null while unknown. */
  contents: { modules: boolean | null; workbench: boolean | null };
  server: ServerStep;
  /** A shipped hybrid's Agent content installs while its Project module waits for an admin. */
  agentPackageAvailable?: boolean;
  /** What a listed module that does not run says about itself. */
  moduleStatus?: string;
  remote?: boolean;
  busy: boolean;
  blocked: boolean;
  progress?: DownloadProgress | null;
  stage?: InstallStage | null;
  failure?: InstallFailure | null;
  /** The server's `log` lines of its install under way, as the page has them. */
  serverLog?: readonly RunLogLine[];
  onOpenSources?: (() => void) | undefined;
  onConfigureWithAi?: (() => void) | undefined;
  onImportFile?: (() => void) | undefined;
  /** Installs (or, for `enable`, enables) it on the server; its outcome, where the page has one. */
  onServer: () => Promise<ServerOutcome> | void;
  /** Asks an admin to install it on the server (a member). */
  onAsk: () => Promise<void>;
  /** The server's copy has been read: Agents can take it. */
  libraryReady: boolean;
  /**
   * This server's Agents are still being read: where the plugin goes is not known yet. The
   * location says so and Install waits, rather than running the server's part alone.
   */
  locating?: boolean;
  /** Asks for the library to be read again while the run waits for it. */
  refreshLibrary?: () => void;
  targets: readonly GuideTarget[];
  /** The Agent chosen to start with; null when none can take the plugin. */
  initialLocation: string | null;
  /**
   * The location's last choice, "New blank Agent": the new Agent's name, and how the run creates it
   * (its target key once it is in the list). Absent, the location has no such choice.
   */
  newAgent?: { name: string; create: () => Promise<string> } | null;
  /** What installing on these Agents ({@link NEW_AGENT} for a new one) runs where; null when nothing. */
  disclosure?: (keys: readonly string[]) => ReactNode;
  /** Adds the plugin to one Agent: null once it took it, else why not. */
  addTo: (key: string) => Promise<string | null>;
  /** Loads the plugin's apps on the Agents that took it; stops between apps once `signal` aborts. */
  prepareApps?: (
    keys: readonly string[],
    reload: boolean,
    signal?: AbortSignal,
  ) => Promise<AppPrepared[]>;
  /** Whether the server's install under way can still be cancelled; null until (or unless) it says. */
  serverRun?: { cancellable: boolean } | null;
  /** Asks the server to cancel its install under way. */
  cancelServer?: () => Promise<ServerCancel>;
  /** A cancel's undo: the plugin off one Agent, the blank Agent deleted, the package out of the library. */
  removeFrom?: (key: string) => Promise<UndoneAgent>;
  deleteAgent?: (key: string) => Promise<string | null>;
  removeFromLibrary?: () => Promise<string | null>;
  /** Opens the plugin with the Agents it was just added to; null when there is nothing to open. */
  onOpenPlugin: ((added: readonly string[]) => void) | null;
  /** The guide is installing, or not: the caller keeps it mounted meanwhile. */
  onRunningChange?: (running: boolean) => void;
  onClose: () => void;
}

export function InstallGuide(props: InstallGuideProps) {
  const words = S.plugins.guide;
  const flow = S.plugins.installModel;
  const runWords = S.plugins.run;
  const needsServer = props.server === "install" || props.server === "enable";
  const agentsAllowed =
    props.forAgents &&
    (props.server === "done" || needsServer || props.agentPackageAvailable === true);
  // A server install already under way (the card's control was pressed elsewhere) opens on its
  // page, to watch it.
  const [page, setPage] = useState<GuideStep>(props.busy ? "installing" : "about");
  // The location follows the caller's default until the person picks one: a guide opened while
  // the Agents are still being read starts with none, and takes the default once they are in.
  const [picked, setPicked] = useState<string | null>(null);
  const initial = props.targets.find((t) => t.key === props.initialLocation);
  const chosen =
    picked ??
    (initial !== undefined && !initial.installed && initial.held === null ? initial.key : null);
  /** No location yet because the Agents are still being read: Install waits for them. */
  const locating = props.locating === true && chosen === null;
  const [choosing, setChoosing] = useState(false);
  const [asked, setAsked] = useState(false);
  const [asking, setAsking] = useState(false);

  const newAgentName = props.newAgent?.name ?? "";
  const nameOf = (key: string) =>
    key === NEW_AGENT ? newAgentName : (props.targets.find((t) => t.key === key)?.name ?? key);
  const names = { machine: props.machineLabel ?? "", agent: nameOf, newAgent: newAgentName };
  const run = useInstallRun({
    busy: props.busy,
    stage: props.stage ?? null,
    failure: props.failure ?? null,
    serverLog: props.serverLog ?? [],
    startServer: props.onServer,
    libraryReady: props.libraryReady,
    refreshLibrary: props.refreshLibrary,
    addTo: props.addTo,
    createAgent: props.newAgent?.create,
    newAgentName,
    prepareApps: props.prepareApps ?? (async () => []),
    nameOf,
    stepNameOf: (step: RunStep) => stepName(step, names),
    remote: props.remote === true,
    serverRun: props.serverRun ?? null,
    cancelServer: props.cancelServer,
    removeFrom: props.removeFrom,
    deleteAgent: props.deleteAgent,
    removeFromLibrary: props.removeFromLibrary,
  });

  // Cancelling is running still: the undo goes on behind a closed dialog too.
  const running = run.phase === "running" || run.phase === "cancelling";
  useEffect(() => {
    props.onRunningChange?.(running || props.busy);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reports a change of state, not of the callback
  }, [running, props.busy]);

  const start = () => {
    setPage("installing");
    const agents = props.forAgents && agentsAllowed && chosen !== null ? [chosen] : [];
    const plan = planRun({
      server:
        props.server === "install" ? "install" : props.server === "enable" ? "enable" : "none",
      remote: props.remote === true,
      modules: props.contents.modules,
      agents,
      workbench: props.contents.workbench,
    });
    run.start(
      plan,
      runWords.log.start(
        props.title,
        props.version ?? null,
        agents.map(nameOf).join(S.todo.listSeparator),
      ),
    );
  };

  const ask = async () => {
    setAsking(true);
    try {
      await props.onAsk();
      setAsked(true);
    } catch {
      // The caller has said why (a toast); the page stays, to try again.
    } finally {
      setAsking(false);
    }
  };

  const watching = run.phase === "idle" && page === "installing";
  const done = run.phase === "done";
  const failed = run.phase === "failed";
  const cancelled = run.phase === "cancelled";
  // A watched install reports its result through the card. Only a local run can be retried here.
  const status = watching && !props.busy ? (props.failure == null ? "done" : "failed") : run.phase;
  const mark = status === "done" || status === "failed" ? status : null;
  const cancelling = status === "cancelling";
  // Watching a server install shows only its server steps. The guide's own run can continue
  // on a machine or an Agent after the server finishes.
  const plan = watching
    ? planRun({
        server: "install",
        remote: props.remote === true,
        modules: props.contents.modules,
        agents: [],
        workbench: null,
      })
    : run.steps;
  const states = watching ? watchedStates(plan, props) : run.states;
  const current =
    run.phase === "running" || (watching && props.busy)
      ? plan.findIndex((step) => states.get(step.key) === "current")
      : -1;
  const activeStep = plan[current];
  // Only the download has a measured fraction. Later steps can outlive the last byte report.
  const value =
    activeStep?.kind === "fetch"
      ? (installReading(props.stage, props.progress)?.value ?? undefined)
      : undefined;
  const amount = value === undefined ? null : `${Math.floor(value * 100)}%`;

  const head = (
    <div className="flex items-start gap-4">
      {activeStep !== undefined ? (
        <IconProgress
          size={props.iconSize}
          value={value}
          label={flow.progressLabel(props.title)}
          valueText={[stepName(activeStep, names), amount].filter(Boolean).join(" ")}
        >
          {props.icon}
        </IconProgress>
      ) : (
        <InstallIcon icon={props.icon} size={props.iconSize} mark={mark} />
      )}
      <div className="min-w-0 flex-1 space-y-1 self-center">
        <h2 className="break-words text-lg font-semibold leading-snug text-fg">{props.title}</h2>
        {(props.publisher !== undefined || props.machineLabel !== undefined) && (
          <p className="flex flex-wrap gap-x-2 break-words text-xs text-fg-muted">
            {props.publisher !== undefined && (
              <span>{words.publisher(publisherName(props.publisher))}</span>
            )}
            {props.machineLabel !== undefined && (
              <span>{S.chat.machineTag(props.machineLabel)}</span>
            )}
          </p>
        )}
        {props.source}
      </div>
      <CloseButton onClose={props.onClose} />
    </div>
  );

  const footer = (children: ReactNode) => (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-muted pt-3">
      {children}
    </div>
  );

  let body: ReactNode;
  if (page === "about") {
    const held = props.server === "held" && !agentsAllowed;
    const askLocation = props.forAgents && agentsAllowed;
    const chosenTarget = props.targets.find((t) => t.key === chosen);
    body = (
      <>
        <section className="space-y-3 text-sm" data-guide-page="about">
          {props.description !== undefined && (
            <p
              className="line-clamp-2 text-balance break-words text-fg"
              data-tooltip={props.description}
            >
              {props.description}
            </p>
          )}
          <GuideAddsLine adds={props.adds} />
          {askLocation && (
            <div className="space-y-2" data-guide-location="">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-xs text-fg-muted">{words.locationLabel}</span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-fg">
                  {chosen === NEW_AGENT ? (
                    <>
                      <GlyphIcon
                        d={ICONS.robotPlus}
                        size={ICON_SIZE.rowLead}
                        className="shrink-0 text-fg-muted"
                      />
                      <span className="truncate">{S.plugins.blankAgent}</span>
                    </>
                  ) : chosenTarget !== undefined ? (
                    <>
                      <AgentAvatar
                        id={chosenTarget.agentId}
                        size={18}
                        className="shrink-0 rounded"
                        src={chosenTarget.avatarSrc}
                      />
                      <span className="truncate">{targetLabel(chosenTarget, props.targets)}</span>
                    </>
                  ) : (
                    <span className="text-fg-muted" data-guide-locating={locating ? "" : undefined}>
                      {locating ? S.common.loading : words.noAgents}
                    </span>
                  )}
                </span>
                <Button
                  size="sm"
                  variant="link"
                  className="shrink-0"
                  aria-expanded={choosing}
                  data-guide-change=""
                  onClick={() => setChoosing((on) => !on)}
                >
                  {words.change}
                </Button>
              </div>
              {choosing && (
                <GuideLocationList
                  targets={props.targets}
                  chosen={chosen}
                  newAgentName={props.newAgent != null ? newAgentName : null}
                  onChoose={setPicked}
                />
              )}
            </div>
          )}
          {props.server === "ask" && (
            <p className="break-words text-fg-muted">{asked ? flow.asked : flow.askBody}</p>
          )}
          {held && <p className="text-fg-muted">{flow.adminOnly}</p>}
          {props.moduleStatus !== undefined &&
            (props.server === "unavailable" || props.agentPackageAvailable === true) && (
              <p className="break-words text-fg-muted">{props.moduleStatus}</p>
            )}
          {askLocation && chosen !== null && props.disclosure?.([chosen])}
        </section>
        {footer(
          <>
            <Button size="sm" variant="secondary" onClick={props.onClose}>
              {S.common.cancel}
            </Button>
            {props.server === "ask" && !agentsAllowed ? (
              asked ? (
                <Button size="sm" variant="primary" onClick={props.onClose}>
                  {flow.finish}
                </Button>
              ) : (
                <Button size="sm" variant="primary" loading={asking} onClick={() => void ask()}>
                  {flow.askAdmin}
                </Button>
              )
            ) : (
              <Button
                size="sm"
                variant="primary"
                data-guide-install=""
                // Reloading the server's plugins is the one effect worth a word, and only on hover.
                {...(needsServer
                  ? { title: S.plugins.applyConfirmWarning(true), "data-tooltip-extra": true }
                  : {})}
                disabled={
                  props.forAgents
                    ? !agentsAllowed ||
                      // The server's part alone may be the install: every Agent may have it already.
                      (needsServer ? props.blocked || locating : chosen === null)
                    : !needsServer || props.blocked
                }
                onClick={start}
              >
                {props.server === "enable" ? flow.enableNow : S.skills.install}
              </Button>
            )}
          </>,
        )}
      </>
    );
  } else {
    const failedStep = run.failure?.step;
    const opener = props.onOpenPlugin;
    const added = run.added;
    body = (
      <>
        <section className="space-y-3 text-sm" data-guide-page="installing">
          <h3 className="break-words font-semibold text-fg" role="status">
            {status === "done"
              ? flow.doneTitle(props.title)
              : status === "failed"
                ? flow.failedTitle(props.title)
                : cancelled
                  ? flow.cancelledTitle(props.title)
                  : runWords.stepsLabel}
            {activeStep !== undefined && (
              <span className="ml-1 whitespace-nowrap text-xs font-normal tabular-nums text-fg-muted">
                {" "}
                {words.stepOf(current + 1, plan.length)}
              </span>
            )}
          </h3>
          <StepLine
            variant="checklist"
            label={runWords.stepsLabel}
            steps={plan.map((step) => {
              const state = states.get(step.key) ?? "pending";
              return {
                key: step.key,
                name: stepName(step, names),
                state,
                aside: state === "current" ? amount : null,
                ...(state === "failed" && step.key === failedStep && run.failure !== null
                  ? {
                      detail: (
                        <span className="whitespace-pre-line text-fg-muted">
                          <FailureText failure={run.failure.failure} />
                        </span>
                      ),
                    }
                  : {}),
              };
            })}
          />
          {failed && run.failure?.server === true && (
            <p
              className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-fg-muted"
              data-testid="install-failure"
            >
              <span>{flow.failedHelp}</span>
              {props.onOpenSources !== undefined && (
                <Button variant="link" size="sm" onClick={props.onOpenSources}>
                  {flow.sourcesSettings}
                </Button>
              )}
              {props.onConfigureWithAi !== undefined && (
                <Button variant="link" size="sm" onClick={props.onConfigureWithAi}>
                  {flow.configureWithAi}
                </Button>
              )}
              {props.onImportFile !== undefined && (
                <Button variant="link" size="sm" onClick={props.onImportFile}>
                  {flow.importFromFile}
                </Button>
              )}
            </p>
          )}
          {failed && <p className="text-xs text-fg-muted">{runWords.retryHint}</p>}
          {cancelled && <p className="break-words text-fg-muted">{flow.cancelledBody}</p>}
          {watching && !props.busy && props.failure != null && (
            <p
              className="whitespace-pre-line break-words text-fg-muted"
              data-testid="install-failure"
            >
              <FailureText failure={props.failure.failure} />
            </p>
          )}
          {done && (
            <p className="break-words text-fg-muted">
              {added.length > 0
                ? flow.doneAgents(added.map(nameOf).join(S.todo.listSeparator))
                : props.remote === true
                  ? words.remoteQueued
                  : props.forAgents
                    ? flow.projectReady
                    : flow.doneService}
            </p>
          )}
          {!watching && (
            <LogFold
              className="border-t border-line-muted pt-2"
              lines={logText(run.log)}
              running={running}
              toggleLabel={runWords.showLog}
              copyLabel={runWords.copyLog}
              logLabel={runWords.logLabel}
            />
          )}
        </section>
        {footer(
          <>
            {running && run.cancelView === "available" && (
              <Button
                size="sm"
                variant="secondary"
                className="mr-auto"
                leading={<GlyphIcon d={ICONS.stopCircle} size={ICON_SIZE.inlineGlyph} />}
                data-guide-cancel=""
                onClick={run.cancel}
              >
                {S.common.cancel}
              </Button>
            )}
            {running && (run.cancelView === "cancelling" || run.cancelView === "finishing") && (
              <span className="mr-auto text-sm text-fg-muted" role="status" data-guide-cancel="">
                {run.cancelView === "cancelling" ? flow.cancelling : flow.finishing}
              </span>
            )}
            {(running || (watching && props.busy)) && (
              <Button size="sm" variant="primary" onClick={props.onClose}>
                {cancelling ? S.common.close : flow.background}
              </Button>
            )}
            {cancelled && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="mr-auto"
                  onClick={() => setPage("about")}
                >
                  {words.back}
                </Button>
                <Button size="sm" variant="primary" onClick={props.onClose}>
                  {flow.finish}
                </Button>
              </>
            )}
            {watching && !props.busy && (
              <Button size="sm" variant="primary" onClick={props.onClose}>
                {flow.finish}
              </Button>
            )}
            {failed && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="mr-auto"
                  onClick={() => setPage("about")}
                >
                  {words.back}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={props.blocked && run.failure?.server === true}
                  onClick={run.retry}
                >
                  <GlyphIcon d={ICONS.rotateCcw} size={ICON_SIZE.inlineGlyph} />
                  {S.common.retry}
                </Button>
              </>
            )}
            {done &&
              (opener !== null && added.length > 0 ? (
                <>
                  <Button size="sm" variant="ghost" onClick={props.onClose}>
                    {flow.finish}
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => opener(added)}>
                    <GlyphIcon d={ICONS.appWindow} />
                    {S.plugins.openApp}
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="primary" onClick={props.onClose}>
                  {flow.finish}
                </Button>
              ))}
          </>,
        )}
      </>
    );
  }

  return (
    <Modal open={props.open} headerless title={flow.flowTitle(props.title)} onClose={props.onClose}>
      <div className="space-y-4">
        {head}
        {body}
      </div>
    </Modal>
  );
}

/** What the plugin adds, counted, on one muted line; nothing until a market package is downloaded. */
function GuideAddsLine({ adds }: { adds: GuideAdds | null }) {
  const words = S.plugins.guide;
  if (adds === null) return null;
  const items = [
    ...(adds.apps > 0 ? [words.apps(adds.apps)] : []),
    ...(adds.skills > 0 ? [words.skills(adds.skills)] : []),
    ...(adds.tools > 0 ? [words.tools(adds.tools)] : []),
    ...(adds.hooks > 0 ? [words.hooks(adds.hooks)] : []),
    ...(adds.module ? [words.module] : []),
  ];
  if (items.length === 0) return null;
  return (
    <p className="text-xs text-fg-muted" data-guide-adds="">
      {items.join(S.todo.listSeparator)}
    </p>
  );
}

/** An Agent as the location names it: namesakes carry their id, and a machine's its machine. */
function targetLabel(t: GuideTarget, all: readonly GuideTarget[]): string {
  const twin = all.some((other) => other.agentId !== t.agentId && other.name === t.name);
  return [
    t.name,
    ...(twin ? [t.agentId] : []),
    ...(t.machine !== null ? [S.chat.machineTag(t.machine)] : []),
  ].join(" ");
}

/**
 * The location's choices, one at a time: every Agent — one that has the plugin shown as
 * installed, one out of reach with why, neither a choice — then "New blank Agent" last.
 */
function GuideLocationList({
  targets,
  chosen,
  newAgentName,
  onChoose,
}: {
  targets: readonly GuideTarget[];
  chosen: string | null;
  /** The new Agent's name; null when the location has no such choice. */
  newAgentName: string | null;
  onChoose: (key: string) => void;
}) {
  const words = S.plugins.guide;
  // One group per list: a guide kept mounted behind another must not share its radios.
  const group = useId();
  return (
    <div
      role="radiogroup"
      aria-label={words.locationList}
      className="max-h-52 divide-y divide-line-muted overflow-y-auto rounded-lg border border-line"
    >
      {targets.map((t) => {
        const label = targetLabel(t, targets);
        // Namesakes (another Agent of the same name, not this one on another machine) show their id.
        const twin = targets.some((other) => other.agentId !== t.agentId && other.name === t.name);
        return (
          <label
            key={t.key}
            className={`flex items-center gap-2 px-3 py-2 ${
              t.installed || t.held !== null ? "cursor-not-allowed" : "cursor-pointer"
            } ${t.held !== null && t.machine !== null ? "opacity-60" : ""}`}
          >
            <Radio
              name={group}
              checked={!t.installed && chosen === t.key}
              disabled={t.installed || t.held !== null}
              aria-label={label}
              onChange={() => onChoose(t.key)}
            />
            <AgentAvatar id={t.agentId} size={22} className="shrink-0 rounded" src={t.avatarSrc} />
            <span className="min-w-0 flex-1 truncate text-fg">
              {t.name}
              {twin && <span className="ml-2 text-xs text-fg-muted">{t.agentId}</span>}
            </span>
            {t.machine !== null && (
              <span className="max-w-[35%] truncate text-xs text-fg-muted">
                {S.chat.machineTag(t.machine)}
              </span>
            )}
            {t.installed ? (
              <span className="shrink-0 text-xs text-fg-muted">{words.alreadyInstalled}</span>
            ) : (
              t.held !== null && (
                <span className="max-w-[40%] shrink-0 truncate text-xs text-fg-muted">
                  {t.held}
                </span>
              )
            )}
          </label>
        );
      })}
      {newAgentName !== null && (
        <label className="flex cursor-pointer items-center gap-2 px-3 py-2">
          <Radio
            name={group}
            checked={chosen === NEW_AGENT}
            aria-label={S.plugins.blankAgent}
            onChange={() => onChoose(NEW_AGENT)}
          />
          <span
            aria-hidden
            className="flex size-[22px] shrink-0 items-center justify-center text-fg-muted"
          >
            <GlyphIcon d={ICONS.robotPlus} size={ICON_SIZE.navRow} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-fg">{S.plugins.blankAgent}</span>
            <span className="block truncate text-xs text-fg-muted">
              {words.newAgentHint(newAgentName)}
            </span>
          </span>
        </label>
      )}
    </div>
  );
}

/**
 * The step line of a server install the guide watches rather than ran (its control was pressed
 * elsewhere): the first step while it runs (the module's once the stream says it is loading),
 * then every step done, or the step it stopped at failed.
 */
function watchedStates(
  plan: readonly RunStep[],
  props: Pick<InstallGuideProps, "busy" | "stage" | "failure">,
): Map<string, "done" | "current" | "failed" | "pending"> {
  const loading = (props.busy ? props.stage : props.failure?.stage)?.stage === "loading";
  const at = loading
    ? Math.max(
        0,
        plan.findIndex((s) => s.kind === "modules"),
      )
    : 0;
  return new Map(
    plan.map((s, i) => [
      s.key,
      !props.busy && props.failure == null
        ? "done"
        : i < at
          ? "done"
          : i > at
            ? "pending"
            : props.busy
              ? "current"
              : "failed",
    ]),
  );
}

/** An npm author as a person reads it: `Name <email>` and `Name (url)` without the address. */
function publisherName(author: string): string {
  return author.replace(/\s*[<(][^>)]*[>)]\s*/g, " ").trim() || author;
}
