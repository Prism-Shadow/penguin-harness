/**
 * The install guide (06 「插件库页」, 2026-12-08): the market's Install opens it, and it walks the
 * plugin in the way a desktop installer does — a step trail across the top, one page per step,
 * Back and Next at the foot:
 *
 * 1. **About** — the icon, name, publisher and version, and what it adds: its Skills, apps
 *    (workbenches), tools (MCP servers), hooks and server module, each counted; a market package
 *    not downloaded yet says what it adds shows once it is. A member facing a plugin an admin
 *    must put on the server first asks an admin here.
 * 2. **Location** — which Agents it goes on, the installer's "where": several may be ticked, the
 *    last install's Agents are ticked to start with (install-history.ts), an Agent that has it
 *    already is ticked and fixed, and the first row creates a new Agent with it. A plugin that
 *    runs a stdio MCP server says here what it runs where, so pressing Install is the consent. A
 *    plugin of server modules alone has no location and skips this page.
 * 3. **Install** — the server's part first when the plugin is not on the server yet (the staged
 *    bar and the step's sentence, install-bar.tsx), then each chosen Agent in turn, one line each.
 *    A failed server install says why, with the next steps and Retry.
 * 4. **Done** — who has it now, and Open (the caller's: the plugin's app, else a chat).
 *
 * This is a new face on the existing mechanism, not a new one: the server install is the page's
 * (`onServer`, whose progress comes back as `busy` / `stage` / `progress` / `failure`), and each
 * Agent install is the page's optimistic `addTo` (agent-plugin-writes.ts underneath).
 *
 * Closing the dialog never stops an install: the caller keeps the guide mounted while it runs
 * (`onRunningChange`), so the Agents chosen still get it once the server has it, and opening the
 * guide again shows where it stands.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  AgentAvatar,
  Button,
  Checkbox,
  CloseButton,
  FailureText,
  GlyphIcon,
  ICON_SIZE,
  ICONS,
  Modal,
  Spinner,
  StepTrail,
} from "@prismshadow/penguin-ui";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { S, toneInk } from "@prismshadow/penguin-web/internal";
import { InstallProgress } from "./install-bar";
import {
  installAmount,
  installStepWords,
  type DownloadProgress,
  type InstallPhase,
  type InstallStep,
} from "./install-progress";
import { InstallIcon, type InstallFailure, type ServerStep } from "./plugin-install-flow";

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
export type GuideStep = "about" | "location" | "installing" | "done";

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
  adds: GuideAdds | null;
  /** The plugin has something for Agents: the location page is part of the guide. */
  forAgents: boolean;
  server: ServerStep;
  /** A shipped hybrid's Agent content installs while its Project module waits for an admin. */
  agentPackageAvailable?: boolean;
  /** What a listed module that does not run says about itself. */
  moduleStatus?: string;
  plan: readonly InstallStep[];
  remote?: boolean;
  busy: boolean;
  blocked: boolean;
  progress?: DownloadProgress | null;
  stage?: InstallStage | null;
  failure?: InstallFailure | null;
  onOpenSources?: (() => void) | undefined;
  onConfigureWithAi?: (() => void) | undefined;
  onImportFile?: (() => void) | undefined;
  /** Installs (or, for `enable`, enables) it on the server. */
  onServer: () => void;
  /** Asks an admin to install it on the server (a member). */
  onAsk: () => Promise<void>;
  /** The server's copy has been read: Agents can take it. */
  libraryReady: boolean;
  targets: readonly GuideTarget[];
  /** The Agents ticked when the location page first shows. */
  initialLocation: readonly string[];
  /** The location page's first row: a new Agent with the plugin; absent, none. */
  newAgentRow?: ReactNode;
  /** What installing on these Agents runs where (a stdio MCP server); null when nothing. */
  disclosure?: (keys: readonly string[]) => ReactNode;
  /** Adds the plugin to one Agent; true once it took it. */
  addTo: (key: string) => Promise<boolean>;
  /** Opens the plugin with the Agents it was just added to; null when there is nothing to open. */
  onOpenPlugin: ((added: readonly string[]) => void) | null;
  /** The guide is installing, or not: the caller keeps it mounted meanwhile. */
  onRunningChange?: (running: boolean) => void;
  onClose: () => void;
}

/** How one chosen Agent's install stands on the install page. */
type AgentRun = "waiting" | "running" | "done" | "failed";

export function InstallGuide(props: InstallGuideProps) {
  const words = S.plugins.guide;
  const flow = S.plugins.installModel;
  const needsServer = props.server === "install" || props.server === "enable";
  const agentsAllowed =
    props.forAgents &&
    (props.server === "done" || needsServer || props.agentPackageAvailable === true);
  const steps: GuideStep[] = props.forAgents
    ? ["about", "location", "installing", "done"]
    : ["about", "installing", "done"];
  // A server install already under way opens on its page, to watch it.
  const [step, setStep] = useState<GuideStep>(props.busy ? "installing" : "about");
  const [chosen, setChosen] = useState<readonly string[]>(() =>
    props.initialLocation.filter((key) => {
      const target = props.targets.find((t) => t.key === key);
      return target !== undefined && !target.installed && target.held === null;
    }),
  );
  const [runs, setRuns] = useState<ReadonlyMap<string, AgentRun>>(new Map());
  // Waiting for the server's part to finish before the Agents' (and whether it has started).
  const [awaitingServer, setAwaitingServer] = useState(false);
  const sawBusy = useRef(false);
  const [asked, setAsked] = useState(false);
  const [asking, setAsking] = useState(false);
  // The latest props, for the steps that run after a render the click did not see.
  const latest = useRef(props);
  latest.current = props;

  const running =
    awaitingServer || [...runs.values()].some((r) => r === "running" || r === "waiting");
  useEffect(() => {
    props.onRunningChange?.(running || props.busy);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reports a change of state, not of the callback
  }, [running, props.busy]);

  /** Adds the plugin to each chosen Agent in turn, then moves to Done. */
  const installAgents = async (keys: readonly string[]) => {
    setRuns(new Map(keys.map((key) => [key, "waiting" as const])));
    let tookIt = 0;
    for (const key of keys) {
      setRuns((m) => new Map(m).set(key, "running"));
      const ok = await latest.current.addTo(key).catch(() => false);
      if (ok) tookIt += 1;
      setRuns((m) => new Map(m).set(key, ok ? "done" : "failed"));
    }
    // Every Agent failing keeps the install page up, with Retry; one taking it is done.
    if (tookIt > 0 || keys.length === 0) setStep("done");
  };

  const start = () => {
    setStep("installing");
    if (needsServer) {
      sawBusy.current = false;
      setAwaitingServer(true);
      props.onServer();
    } else if (props.forAgents) void installAgents(chosen);
    else setStep("done");
  };

  // The server's part ends: on to the Agents when it took, or stay with its failure.
  useEffect(() => {
    if (!awaitingServer) return;
    if (props.busy) {
      sawBusy.current = true;
      return;
    }
    if (!sawBusy.current && props.failure == null) return;
    setAwaitingServer(false);
    if (props.failure != null) return;
    if (props.forAgents && props.libraryReady && chosen.length > 0) void installAgents(chosen);
    else setStep("done");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- driven by the server's reports
  }, [awaitingServer, props.busy, props.failure, props.libraryReady]);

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

  const nameOf = (key: string) => props.targets.find((t) => t.key === key)?.name ?? key;
  const added = [...runs].filter(([, r]) => r === "done").map(([key]) => key);
  const failedKeys = [...runs].filter(([, r]) => r === "failed").map(([key]) => key);
  const serverFailed = props.failure != null && !props.busy;
  const trailAt = steps.indexOf(step) + (step === "done" ? 1 : 0);
  const mark =
    step === "done"
      ? "done"
      : props.busy
        ? "running"
        : serverFailed && step === "installing"
          ? "failed"
          : null;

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
  if (step === "about") {
    const held = props.server === "held" && !agentsAllowed;
    body = (
      <>
        <section className="space-y-3 text-sm">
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
                onClick={() => setStep("location")}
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
  } else if (step === "location") {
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
            <Button size="sm" variant="ghost" className="mr-auto" onClick={() => setStep("about")}>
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
  } else if (step === "installing") {
    const showBar = needsServer || props.busy || serverFailed;
    const phase: InstallPhase = props.busy ? "running" : serverFailed ? "failed" : "done";
    const sentence = installStepWords(props.progress, props.stage, false, props.remote === true);
    const amount = installAmount(props.progress);
    const allFailed = runs.size > 0 && !running && added.length === 0;
    body = (
      <>
        <section className="space-y-3 text-sm" role="status">
          <h3 className="font-semibold text-fg">{words.installingTitle(props.title)}</h3>
          {showBar && (
            <div className="space-y-2">
              <InstallProgress
                plan={props.plan.filter((s) => s !== "agents")}
                phase={phase}
                stage={props.failure?.stage ?? props.stage}
                progress={props.failure?.progress ?? props.progress}
                label={flow.progressLabel(props.title)}
                valueText={props.busy ? sentence : undefined}
              />
              {props.busy && (
                <p className="flex items-baseline justify-between gap-3 text-fg">
                  <span className="min-w-0 break-words">{sentence}</span>
                  {amount !== null && (
                    <span className="shrink-0 tabular-nums text-fg-muted">{amount}</span>
                  )}
                </p>
              )}
              {props.busy && <p className="text-xs text-fg-muted">{flow.noCancel}</p>}
            </div>
          )}
          {serverFailed && (
            <div className="space-y-1.5" data-testid="install-failure">
              <p className="break-words font-medium text-fg">{flow.failedTitle(props.title)}</p>
              <p className="break-words text-fg-muted">
                <FailureText failure={props.failure!.failure} />
              </p>
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-fg-muted">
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
            </div>
          )}
          {props.forAgents && chosen.length > 0 && (
            <ul className="space-y-1.5" aria-label={words.steps.location}>
              {chosen.map((key) => (
                <AgentRunLine key={key} name={nameOf(key)} run={runs.get(key) ?? "waiting"} />
              ))}
            </ul>
          )}
        </section>
        {footer(
          <>
            {props.busy && (
              <Button size="sm" variant="secondary" onClick={props.onClose}>
                {flow.background}
              </Button>
            )}
            {serverFailed && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="mr-auto"
                  onClick={() => setStep(props.forAgents ? "location" : "about")}
                >
                  {words.back}
                </Button>
                <Button size="sm" variant="primary" disabled={props.blocked} onClick={start}>
                  {S.common.retry}
                </Button>
              </>
            )}
            {allFailed && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="mr-auto"
                  onClick={() => setStep("location")}
                >
                  {words.back}
                </Button>
                <Button size="sm" variant="primary" onClick={() => void installAgents(failedKeys)}>
                  {S.common.retry}
                </Button>
              </>
            )}
          </>,
        )}
      </>
    );
  } else {
    const opener = props.onOpenPlugin;
    body = (
      <>
        <section className="space-y-1 text-sm">
          <h3 className="font-semibold text-fg">{flow.doneTitle(props.title)}</h3>
          <p className="break-words text-fg-muted">
            {added.length > 0
              ? flow.doneAgents(added.map(nameOf).join(S.todo.listSeparator))
              : props.remote === true
                ? words.remoteQueued
                : props.forAgents
                  ? flow.projectReady
                  : flow.doneService}
          </p>
          {failedKeys.length > 0 && (
            <p className={`break-words ${toneInk.attention}`}>
              {words.partFailed(failedKeys.map(nameOf).join(S.todo.listSeparator))}
            </p>
          )}
        </section>
        {footer(
          opener !== null && added.length > 0 ? (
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
          ),
        )}
      </>
    );
  }

  return (
    <Modal open={props.open} headerless title={flow.flowTitle(props.title)} onClose={props.onClose}>
      <div className="space-y-4">
        {head}
        <StepTrail
          steps={steps.map((s) => words.steps[s])}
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

/** One chosen Agent's line on the install page: its name and where its install stands. */
function AgentRunLine({ name, run }: { name: string; run: AgentRun }) {
  const words = S.plugins.guide;
  const state =
    run === "waiting"
      ? words.agentWaiting
      : run === "running"
        ? words.agentRunning
        : run === "done"
          ? words.agentDone
          : words.agentFailed;
  return (
    <li className="flex items-center justify-between gap-3" data-agent-run={run}>
      <span className="min-w-0 truncate text-fg">{name}</span>
      <span
        className={`inline-flex shrink-0 items-center gap-1.5 text-xs ${
          run === "done" ? toneInk.success : run === "failed" ? toneInk.attention : "text-fg-muted"
        }`}
      >
        {run === "running" && <Spinner size="sm" label={words.agentRunning} />}
        {run === "done" && <GlyphIcon d={ICONS.checkCircle} size={ICON_SIZE.inlineGlyph} />}
        {run === "failed" && <GlyphIcon d={ICONS.triangleAlert} size={ICON_SIZE.inlineGlyph} />}
        {state}
      </span>
    </li>
  );
}
