/**
 * The install guide (06 「插件库页」): the market's Install opens it, and it walks the plugin in
 * the way a desktop installer does — a step trail across the top, one page per step, Back and
 * Next at the foot:
 *
 * 1. **About** — the icon, name, publisher and version, where it comes from (plugin-source.tsx),
 *    and what it adds: its Skills, apps (workbenches), tools (MCP servers), hooks and server
 *    module, each counted; a market package not downloaded yet says what it adds shows once it
 *    is. A member facing a plugin an admin must put on the server first asks an admin here.
 * 2. **Location** — which Agents it goes on, the installer's "where": several may be ticked, the
 *    last install's Agents are ticked to start with (install-history.ts), an Agent that has it
 *    already is ticked and fixed, and the first row creates a new Agent with it. A plugin that
 *    runs a stdio MCP server says here what it runs where, so pressing Install is the consent.
 *    A plugin known to carry server modules alone has no location; a market package not read
 *    yet has one, since most carry something for Agents.
 * 3. **Install** — one run, from the one press of Install to Open (2026-12-09, "make the install
 *    one line"): the server's part when the plugin is not there yet, the library reading it, each
 *    chosen Agent, then the plugin's apps — a step line with each step's state, and the run's log
 *    folded underneath until asked (install-run.ts, use-install-run.ts). A failed step says why,
 *    and Retry picks the run up there. Done, the same page offers Open (the caller's: the
 *    plugin's app, else a chat) and Finish.
 *
 * Closing the dialog never stops an install: the caller keeps the guide mounted while it runs
 * (`onRunningChange`), so the run goes on to its end, and opening the guide again shows where it
 * stands.
 */
import { useEffect, useState, type ReactNode } from "react";

import {
  AgentAvatar,
  Button,
  Checkbox,
  CloseButton,
  FailureText,
  GlyphIcon,
  ICON_SIZE,
  ICONS,
  LogFold,
  Modal,
  StepLine,
  StepTrail,
} from "@prismshadow/penguin-ui";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";
import { installAmount, type DownloadProgress } from "./install-progress";
import { logText, planRun, stepName, type RunLogLine, type RunStep } from "./install-run";
import { InstallIcon, type InstallFailure, type ServerStep } from "./plugin-install-flow";
import { useInstallRun, type AppPrepared, type ServerOutcome } from "./use-install-run";

/** What the plugin adds, counted; null while a market package has not been downloaded. */
export interface GuideAdds {
  skills: number;
  apps: number;
  tools: number;
  hooks: number;
  module: boolean;
}

/** One Agent the location page offers. */
export interface GuideTarget {
  key: string;
  agentId: string;
  name: string;
  /** The machine it lives on, by alias; null for this server. */
  machine: string | null;
  avatarSrc?: string | undefined;
  /** It carries the whole plugin already: ticked and fixed. */
  installed: boolean;
  /** Why it cannot take the plugin right now (out of reach, installs unread); null when it can. */
  held: string | null;
}

/** The guide's pages, in order. */
export type GuideStep = "about" | "location" | "installing";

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
  /** Where the plugin comes from: one line under its name (plugin-source.tsx). */
  source?: ReactNode;
  adds: GuideAdds | null;
  /** The plugin has, or may have, something for Agents: the location page is part of the guide. */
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
  /** Asks for the library to be read again while the run waits for it. */
  refreshLibrary?: () => void;
  targets: readonly GuideTarget[];
  /** The Agents ticked when the location page first shows. */
  initialLocation: readonly string[];
  /** The location page's first row: a new Agent with the plugin; absent, none. */
  newAgentRow?: ReactNode;
  /** What installing on these Agents runs where (a stdio MCP server); null when nothing. */
  disclosure?: (keys: readonly string[]) => ReactNode;
  /** Adds the plugin to one Agent: null once it took it, else why not. */
  addTo: (key: string) => Promise<string | null>;
  /** Loads the plugin's apps on the Agents that took it. */
  prepareApps?: (keys: readonly string[], reload: boolean) => Promise<AppPrepared[]>;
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
  const pages: GuideStep[] = props.forAgents
    ? ["about", "location", "installing"]
    : ["about", "installing"];
  // A server install already under way (the card's control was pressed elsewhere) opens on its
  // page, to watch it.
  const [page, setPage] = useState<GuideStep>(props.busy ? "installing" : "about");
  const [chosen, setChosen] = useState<readonly string[]>(() =>
    props.initialLocation.filter((key) => {
      const target = props.targets.find((t) => t.key === key);
      return target !== undefined && !target.installed && target.held === null;
    }),
  );
  const [asked, setAsked] = useState(false);
  const [asking, setAsking] = useState(false);

  const nameOf = (key: string) => props.targets.find((t) => t.key === key)?.name ?? key;
  const names = { machine: props.machineLabel ?? "", agent: nameOf };
  const run = useInstallRun({
    busy: props.busy,
    stage: props.stage ?? null,
    failure: props.failure ?? null,
    serverLog: props.serverLog ?? [],
    startServer: props.onServer,
    libraryReady: props.libraryReady,
    refreshLibrary: props.refreshLibrary,
    addTo: props.addTo,
    prepareApps: props.prepareApps ?? (async () => []),
    nameOf,
    stepNameOf: (step: RunStep) => stepName(step, names),
    remote: props.remote === true,
  });

  const running = run.phase === "running";
  useEffect(() => {
    props.onRunningChange?.(running || props.busy);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reports a change of state, not of the callback
  }, [running, props.busy]);

  const start = () => {
    setPage("installing");
    const agents = props.forAgents && agentsAllowed ? chosen : [];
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
  const trailAt = done ? pages.length : pages.indexOf(page);
  const mark = done ? "done" : running || props.busy ? "running" : failed ? "failed" : null;

  const head = (
    <div className="flex items-start gap-3">
      <InstallIcon icon={props.icon} size={props.iconSize} mark={mark} />
      <div className="min-w-0 flex-1 self-center">
        <h2 className="break-words text-base font-semibold text-fg">{props.title}</h2>
        <p className="flex flex-wrap gap-x-2 break-words text-xs text-fg-muted">
          {props.publisher !== undefined && <span>{words.publisher(props.publisher)}</span>}
          {props.version !== undefined && <span className="font-mono">v{props.version}</span>}
          {props.machineLabel !== undefined && <span>{S.chat.machineTag(props.machineLabel)}</span>}
        </p>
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
    body = (
      <>
        <section className="space-y-3 text-sm">
          {props.source}
          {props.description !== undefined && (
            <p className="break-words text-fg">{props.description}</p>
          )}
          <div className="space-y-1.5">
            <h3 className="text-xs font-medium text-fg-muted">{words.addsTitle}</h3>
            <GuideAddsList adds={props.adds} />
          </div>
          {props.server === "ask" && (
            <p className="break-words text-fg-muted">{asked ? flow.asked : flow.askBody}</p>
          )}
          {held && <p className="text-fg-muted">{flow.adminOnly}</p>}
          {props.server === "install" && (
            <p className="break-words text-fg-muted">
              {props.forAgents
                ? flow.prepareForAgents
                : props.adds !== null
                  ? flow.prepareService
                  : flow.preparePackage}
            </p>
          )}
          {props.server === "enable" && (
            <p className="break-words text-fg-muted">{flow.projectServiceHelp}</p>
          )}
          {props.moduleStatus !== undefined &&
            (props.server === "unavailable" || props.agentPackageAvailable === true) && (
              <p className="break-words text-fg-muted">{props.moduleStatus}</p>
            )}
          {needsServer && (
            <p className="text-xs text-fg-muted">{S.plugins.applyConfirmWarning(true)}</p>
          )}
        </section>
        {footer(
          <>
            <Button size="sm" variant="ghost" onClick={props.onClose}>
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
            ) : props.forAgents ? (
              <Button
                size="sm"
                variant="primary"
                data-guide-next=""
                disabled={!agentsAllowed}
                onClick={() => setPage("location")}
              >
                {words.next}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={!needsServer || props.blocked}
                onClick={start}
              >
                {props.server === "enable" ? flow.enableNow : S.skills.install}
              </Button>
            )}
          </>,
        )}
      </>
    );
  } else if (page === "location") {
    const toggle = (key: string, on: boolean) =>
      setChosen((keys) => (on ? [...keys, key] : keys.filter((k) => k !== key)));
    body = (
      <>
        <section className="space-y-3 text-sm">
          <p className="text-fg-muted">{words.locationHelp}</p>
          {props.newAgentRow}
          {props.targets.length === 0 ? (
            <p className="text-xs text-fg-muted">{words.noAgents}</p>
          ) : (
            <ul
              aria-label={words.steps.location}
              className="max-h-44 divide-y divide-line-muted overflow-y-auto rounded-lg border border-line"
            >
              {props.targets.map((t) => {
                // Namesakes (another Agent of the same name, not this one on another machine) carry
                // their id, in words and in the name read out.
                const twin = props.targets.some(
                  (other) => other.agentId !== t.agentId && other.name === t.name,
                );
                const label = [
                  t.name,
                  ...(twin ? [t.agentId] : []),
                  ...(t.machine !== null ? [S.chat.machineTag(t.machine)] : []),
                ].join(" ");
                return (
                  <li
                    key={t.key}
                    className={t.held !== null && t.machine !== null ? "opacity-60" : ""}
                  >
                    <label className="flex items-center gap-2 px-3 py-2">
                      <Checkbox
                        checked={t.installed || chosen.includes(t.key)}
                        disabled={t.installed || t.held !== null}
                        aria-label={label}
                        onChange={(on) => toggle(t.key, on)}
                      />
                      <AgentAvatar
                        id={t.agentId}
                        size={22}
                        className="shrink-0 rounded"
                        src={t.avatarSrc}
                      />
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
                        <span className="shrink-0 text-xs text-fg-muted">
                          {words.alreadyInstalled}
                        </span>
                      ) : (
                        t.held !== null && (
                          <span className="max-w-[40%] shrink-0 truncate text-xs text-fg-muted">
                            {t.held}
                          </span>
                        )
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {chosen.length > 0 && props.disclosure?.(chosen)}
        </section>
        {footer(
          <>
            <Button size="sm" variant="ghost" className="mr-auto" onClick={() => setPage("about")}>
              {words.back}
            </Button>
            <Button
              size="sm"
              variant="primary"
              // The server's part alone may be the install: every Agent may have it already.
              disabled={needsServer ? props.blocked : chosen.length === 0}
              onClick={start}
            >
              {S.skills.install}
            </Button>
          </>,
        )}
      </>
    );
  } else {
    // Watching an install this guide did not start: the server's part alone, as the page reports it.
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
    const amount = installAmount(props.progress);
    const failedStep = run.failure?.step;
    const opener = props.onOpenPlugin;
    const added = run.added;
    body = (
      <>
        <section className="space-y-3 text-sm">
          <h3 className="font-semibold text-fg" role="status">
            {done
              ? flow.doneTitle(props.title)
              : failed
                ? flow.failedTitle(props.title)
                : words.installingTitle(props.title)}
          </h3>
          <StepLine
            label={runWords.stepsLabel}
            steps={plan.map((step) => {
              const state = states.get(step.key) ?? "pending";
              const showAmount = step.kind === "fetch" && state === "current" && amount !== null;
              return {
                key: step.key,
                name: stepName(step, names),
                state,
                ...(showAmount ? { aside: amount } : {}),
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
          {(running || (watching && props.busy)) && (
            <p className="text-xs text-fg-muted">{flow.noCancel}</p>
          )}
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
            {(running || (watching && props.busy)) && (
              <Button size="sm" variant="secondary" onClick={props.onClose}>
                {flow.background}
              </Button>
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
                  onClick={() => setPage(props.forAgents ? "location" : "about")}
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
        <StepTrail
          steps={pages.map((s) => words.steps[s])}
          current={trailAt}
          label={words.stepsLabel}
        />
        {body}
      </div>
    </Modal>
  );
}

/** What the plugin adds, one counted line per kind it has; unknown until it is downloaded. */
function GuideAddsList({ adds }: { adds: GuideAdds | null }) {
  const words = S.plugins.guide;
  if (adds === null) return <p className="text-fg-muted">{words.addsUnknown}</p>;
  const items: { key: string; glyph: string; text: string }[] = [];
  if (adds.skills > 0)
    items.push({ key: "skills", glyph: ICONS.bookOpen, text: words.skills(adds.skills) });
  if (adds.apps > 0)
    items.push({ key: "apps", glyph: ICONS.appWindow, text: words.apps(adds.apps) });
  if (adds.tools > 0)
    items.push({ key: "tools", glyph: ICONS.plug, text: words.tools(adds.tools) });
  if (adds.hooks > 0)
    items.push({ key: "hooks", glyph: ICONS.fishHook, text: words.hooks(adds.hooks) });
  if (adds.module) items.push({ key: "module", glyph: ICONS.server, text: words.module });
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-fg">
      {items.map((item) => (
        <li key={item.key} className="inline-flex items-center gap-1.5">
          <GlyphIcon d={item.glyph} size={ICON_SIZE.rowLead} className="text-fg-muted" />
          {item.text}
        </li>
      ))}
    </ul>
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
