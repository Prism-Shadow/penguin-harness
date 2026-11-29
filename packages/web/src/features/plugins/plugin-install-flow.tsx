/**
 * A plugin's install, decided in one place and then run to the end: the popover its button opens
 * (the UI package's `ConfirmPopover`, a sheet on a phone), the way a phone's store asks once and
 * then fills the button until the app opens.
 *
 * The popover asks only what this install needs, and nothing else is there to read:
 *
 * - **Install** (or **Add to agent**, when an admin put the plugin on the server and no agent has
 *   it yet): the agents to add it to, one pre-selected — the agent of the conversation or the
 *   Agent settings the person came from, else the Project's default agent — and the others
 *   listed to tick as well, those that have it already marked as such; the new blank agent, once
 *   the plugin is on the server; the command each of its stdio servers will run, when the plugin
 *   brings one an agent lacks; where it installs, in one line, when the install puts it on a
 *   server; and the one button. Nothing is added to an agent the person has not seen ticked
 *   (ask first): the press is the confirmation, and from it the install runs without another
 *   question, on the button and the cover.
 * - **Ask**: a member, and the plugin is not on the server. Only an admin installs there: one
 *   button tells an admin, and the popover then says it has.
 * - **Uninstall**: the install backwards, from the plugin's page — the agents that have it, all
 *   ticked, to tick off any that keep it; and, for an admin, whether it leaves the server too:
 *   ticked when nothing else there would still use it, and then every agent there loses it
 *   (their rows stay ticked), others in other projects counted. A plugin the build ships says it
 *   stays on the server; one a Project's shared table lists says where to remove it first.
 * - **Running**: a press on a button whose install (or uninstall) is under way says where it is —
 *   the staged bar at full width, the step in a sentence, the amount — and that it cannot be
 *   stopped and carries on whatever the person does next.
 *
 * Closing it before the press starts nothing and stops nothing. The rest of what a plugin's
 * agents need — updating one, setting up its MCP servers — is the agents list (plugin-card.tsx
 * `AgentsDialog`), opened from the plugin's page.
 */
import { useState, type ReactNode, type RefObject } from "react";

import {
  AgentAvatar,
  Button,
  ConfirmPopover,
  FailureText,
  GlyphIcon,
  ICON_SIZE,
  ICONS,
  InstallRing,
} from "@prismshadow/penguin-ui";
import type { Failure } from "@prismshadow/penguin-ui";
import { S } from "../../lib/strings";
import { toneInk } from "../../lib/tone";
import { InstallProgress } from "./install-bar";
import type { AttachProgress, DownloadProgress, InstallStep } from "./install-progress";
import type { InstallStage } from "../../api/endpoints";

/** An agent the popover lists. */
export interface AgentChoice {
  /** The install target's key. */
  key: string;
  agentId: string;
  name: string;
  /** The agent's own picture, when it has one. */
  avatarSrc?: string | undefined;
  /** The alias of the machine it lives on; null for this server. */
  machine: string | null;
  /** It has the whole plugin already: ticked, and not to be ticked off here. */
  added: boolean;
  /** Why it cannot take it right now (its machine is out of reach, its installs not read yet). */
  held: string | null;
}

/** What a running install shows in the popover. */
export interface RunningInstall {
  plan: readonly InstallStep[];
  stage: InstallStage | null;
  progress: DownloadProgress | null;
  attach: AttachProgress | null;
  /** An uninstall, rather than an install: at the agents, or at the server. */
  uninstall?: "agents" | "server" | undefined;
  /** The step in a sentence, and the amount beside it when the server reports one. */
  sentence: string;
  amount: string | null;
}

/** Whether an uninstall takes the plugin off the server too, and what the popover says about it. */
export interface UninstallServerChoice {
  /** The checkbox's words: this server, or the machine the card is from. */
  label: string;
  /** It can go: not built in, no shared table lists it, and who else has it is known. */
  available: boolean;
  on: boolean;
  onToggle: (on: boolean) => void;
  /** Under it: why it cannot go, or what going does. */
  note: string | null;
  /** Asks again who has it, when that could not be read. */
  onRetry?: (() => void) | undefined;
}

export type InstallPopoverProps = {
  open: boolean;
  onClose: () => void;
  anchor: RefObject<HTMLElement | null>;
  /** Which of the button's edges it lines up with: the one away from the nearer side. */
  align?: "start" | "end";
  /** The plugin's display name. */
  title: string;
} & (
  | {
      mode: "install" | "add";
      /** The agents it can go on; null for a plugin of server modules alone. */
      agents: readonly AgentChoice[] | null;
      chosen: ReadonlySet<string>;
      onChoose: (key: string, on: boolean) => void;
      /** The new blank agent, once the plugin is on the server; absent before. */
      onBlankAgent?: (() => void) | undefined;
      /** What its stdio servers will run on the chosen agents' server; null when nothing. */
      commands: ReactNode | null;
      /** Where it installs, in one line, when the install puts it on a server; null otherwise. */
      where: string | null;
      onConfirm: () => void;
    }
  | {
      mode: "uninstall";
      /** The agents that have it; null for a plugin of server modules alone. */
      agents: readonly AgentChoice[] | null;
      chosen: ReadonlySet<string>;
      onChoose: (key: string, on: boolean) => void;
      /** The server's copy; null when the reader cannot take it away (a member). */
      server: UninstallServerChoice | null;
      /** What goes with an agent's copy, said in small type over the button. */
      copies: string | null;
      onConfirm: () => void;
    }
  | { mode: "ask"; onAsk: () => Promise<void> }
  | { mode: "running"; running: RunningInstall }
);

export function InstallPopover(props: InstallPopoverProps) {
  const words = S.plugins.installModel;
  const [asked, setAsked] = useState(false);
  const [asking, setAsking] = useState(false);
  const heading =
    props.mode === "running"
      ? props.running.uninstall !== undefined
        ? words.uninstallingTitle(props.title)
        : words.installingTitle(props.title)
      : props.mode === "uninstall"
        ? words.uninstallFlowTitle(props.title)
        : props.mode === "add"
          ? words.addTitle(props.title)
          : props.mode === "ask"
            ? asked
              ? words.askedTitle
              : words.askTitle
            : words.flowTitle(props.title);

  let body: ReactNode;
  if (props.mode === "running") {
    const run = props.running;
    body = (
      <div className="space-y-2">
        <InstallProgress
          plan={run.plan}
          phase="running"
          stage={run.stage}
          progress={run.progress}
          attach={run.attach}
          removingServer={run.uninstall === "server"}
          label={words.progressLabel(props.title)}
          valueText={run.sentence}
        />
        <p className="flex items-baseline justify-between gap-3 text-sm text-fg">
          <span className="min-w-0 break-words">{run.sentence}</span>
          {run.amount !== null && (
            <span className="shrink-0 tabular-nums text-fg-muted">{run.amount}</span>
          )}
        </p>
        <p className="text-xs text-fg-muted">
          {run.uninstall !== undefined ? words.noCancelUninstall : words.noCancel}
        </p>
      </div>
    );
  } else if (props.mode === "uninstall") {
    const server = props.server;
    // Off the server, it leaves every agent there: their rows stay ticked.
    const all = server?.on === true && server.available;
    const agents = props.agents;
    const picked =
      agents?.filter((a) => a.held === null && (all || props.chosen.has(a.key))).length ?? 0;
    body = (
      <div className="space-y-3">
        {agents !== null && agents.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs text-fg-muted">{words.removeFrom}</p>
            <ul
              aria-label={words.removeFrom}
              className="-mx-1.5 max-h-48 overflow-y-auto"
              data-testid="uninstall-agents"
            >
              {agents.map((agent) => (
                <AgentChoiceRow
                  key={agent.key}
                  agent={agent}
                  chosen={all || props.chosen.has(agent.key)}
                  locked={all}
                  onChoose={(on) => props.onChoose(agent.key, on)}
                />
              ))}
            </ul>
          </div>
        )}
        {server !== null && (
          <div className="space-y-1">
            <label
              className={`-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-1.5 text-sm text-fg ${
                server.available ? "hover:bg-control-hover" : "opacity-60"
              }`}
            >
              <input
                type="checkbox"
                checked={all}
                disabled={!server.available}
                onChange={(e) => server.onToggle(e.target.checked)}
                className="shrink-0 accent-current"
                data-testid="uninstall-server"
              />
              <span className="min-w-0 flex-1">{server.label}</span>
            </label>
            {server.note !== null && (
              <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-fg-muted">
                <span className="min-w-0 break-words">{server.note}</span>
                {server.onRetry !== undefined && (
                  <Button variant="link" size="sm" onClick={server.onRetry}>
                    {S.common.retry}
                  </Button>
                )}
              </p>
            )}
          </div>
        )}
        {props.copies !== null && (picked > 0 || all) && (
          <p className="text-xs text-fg-muted">{props.copies}</p>
        )}
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="danger"
            data-autofocus
            disabled={picked === 0 && !all}
            onClick={props.onConfirm}
          >
            {S.skills.uninstall}
          </Button>
        </div>
      </div>
    );
  } else if (props.mode === "ask") {
    const ask = async () => {
      setAsking(true);
      try {
        await props.onAsk();
        setAsked(true);
      } catch {
        // The caller has said why (a toast); the popover stays as it was, to try again.
      } finally {
        setAsking(false);
      }
    };
    body = (
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{asked ? words.asked : words.askBody}</p>
        {!asked && (
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="primary"
              data-autofocus
              loading={asking}
              onClick={() => void ask()}
            >
              {words.askAdmin}
            </Button>
          </div>
        )}
      </div>
    );
  } else {
    const agents = props.agents;
    const fresh = agents?.filter((a) => props.chosen.has(a.key) && !a.added).length ?? 0;
    // Adding to agents alone needs one ticked; an install also puts the plugin on the server.
    const ready = props.mode === "install" || fresh > 0;
    body = (
      <div className="space-y-3">
        {agents !== null && (
          <div className="space-y-1.5">
            <p className="text-xs text-fg-muted">{words.addTo}</p>
            <ul
              aria-label={words.addTo}
              className="-mx-1.5 max-h-48 overflow-y-auto"
              data-testid="install-agents"
            >
              {agents.map((agent) => (
                <AgentChoiceRow
                  key={agent.key}
                  agent={agent}
                  chosen={agent.added || props.chosen.has(agent.key)}
                  onChoose={(on) => props.onChoose(agent.key, on)}
                />
              ))}
            </ul>
            {props.onBlankAgent !== undefined && (
              <Button
                size="sm"
                variant="ghost"
                className="-ml-1.5"
                leading={<GlyphIcon d={ICONS.robotPlus} size={ICON_SIZE.rowLead} />}
                onClick={props.onBlankAgent}
              >
                {S.plugins.blankAgent}
              </Button>
            )}
          </div>
        )}
        {props.commands}
        {props.where !== null && <p className="text-xs text-fg-muted">{props.where}</p>}
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="primary"
            data-autofocus
            disabled={!ready}
            onClick={props.onConfirm}
          >
            {props.mode === "add" ? words.add : S.skills.install}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <ConfirmPopover
      open={props.open}
      onClose={props.onClose}
      anchor={props.anchor}
      align={props.align ?? "end"}
      label={heading}
    >
      <div className="space-y-3" data-install-popover={props.mode}>
        <h2 className="break-words text-sm font-semibold text-fg">{heading}</h2>
        {body}
      </div>
    </ConfirmPopover>
  );
}

/** One agent in the popover: ticked or not, its picture and name, its machine, what holds it. */
function AgentChoiceRow({
  agent,
  chosen,
  locked = false,
  onChoose,
}: {
  agent: AgentChoice;
  chosen: boolean;
  /** Held as it is drawn: an uninstall off the server takes every agent's copy. */
  locked?: boolean;
  onChoose: (on: boolean) => void;
}) {
  const off = locked || agent.added || agent.held !== null;
  return (
    <li>
      <label
        className={`flex items-center gap-2 rounded-md px-1.5 py-1.5 text-sm text-fg ${
          off ? "" : "hover:bg-control-hover"
        } ${agent.held !== null ? "opacity-60" : ""}`}
        {...(agent.held !== null ? { "data-tooltip": agent.held, "data-tooltip-extra": true } : {})}
      >
        <input
          type="checkbox"
          value={agent.key}
          checked={chosen}
          disabled={off}
          onChange={(e) => onChoose(e.target.checked)}
          className="shrink-0 accent-current"
        />
        <AgentAvatar
          id={agent.agentId}
          size={20}
          className="shrink-0 rounded"
          src={agent.avatarSrc}
        />
        <span className="min-w-0 flex-1 truncate">{agent.name}</span>
        {agent.machine !== null && (
          <span className="max-w-[40%] shrink-0 truncate text-xs text-fg-muted">
            {S.chat.machineTag(agent.machine)}
          </span>
        )}
        {agent.added && (
          <span className="shrink-0 text-xs text-fg-muted">
            {S.plugins.installModel.addedToAgent}
          </span>
        )}
      </label>
    </li>
  );
}

/** The ring stands this far outside the icon, as the App Center's does around a tile. */
const RING_GAP_PX = 6;

/**
 * A plugin's icon as the App Center draws an app being installed: dimmed under a turning ring
 * while the install runs, the attention mark on its corner when it stopped. The marks overhang
 * the icon, so the layout around it is the same in every state. The market's list rows and the
 * plugin's page draw it alike; a card draws the same over its cover.
 */
export function InstallIcon({
  icon,
  size,
  mark,
}: {
  icon: ReactNode;
  size: number;
  mark: "running" | "failed" | null;
}) {
  return (
    <span className="relative flex shrink-0" style={{ width: size, height: size }}>
      <span className={`flex ${mark === "running" ? "opacity-50" : ""}`}>{icon}</span>
      {mark === "running" && (
        <InstallRing
          size={size + 2 * RING_GAP_PX}
          className="pointer-events-none absolute -left-1.5 -top-1.5 text-accent"
        />
      )}
      {mark === "failed" && (
        <span
          aria-hidden
          className={`absolute -left-1.5 -top-1.5 rounded-full bg-canvas ${toneInk.attention}`}
        >
          <GlyphIcon d={ICONS.triangleAlert} size={ICON_SIZE.rowLead} />
        </span>
      )}
    </span>
  );
}

/**
 * Why an install stopped, as a note under the plugin's head on its page, with what to do next
 * instead of a dead end: another registry or mirror in Plugin Sources, or a zip import (an
 * admin's), for a download that failed. Attention ink with its mark, never red text; it stays
 * until dismissed or the next attempt. A plugin that reached the server and was not added to an
 * agent, and an uninstall that stopped, say exactly that in words of their own (`atAgents`), and
 * only Retry helps there.
 */
export function InstallFailureNote({
  failure,
  atAgents = false,
  onOpenSources,
  onImportFile,
  onDismiss,
}: {
  failure: Failure;
  atAgents?: boolean;
  onOpenSources?: (() => void) | undefined;
  onImportFile?: (() => void) | undefined;
  onDismiss?: (() => void) | undefined;
}) {
  const words = S.plugins.installModel;
  const text = atAgents ? failure.text : words.failedNote(failure.text);
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1" data-testid="install-failure">
      <span className={`inline-flex min-w-0 items-baseline gap-1 ${toneInk.attention}`}>
        <GlyphIcon
          d={ICONS.triangleAlert}
          size={ICON_SIZE.inlineGlyph}
          className="shrink-0 self-center"
        />
        <span className="min-w-0 break-words">
          <FailureText failure={{ ...failure, text }} />
        </span>
      </span>
      {!atAgents && onOpenSources !== undefined && (
        <Button variant="link" size="sm" onClick={onOpenSources}>
          {words.sourcesSettings}
        </Button>
      )}
      {!atAgents && onImportFile !== undefined && (
        <Button variant="link" size="sm" onClick={onImportFile}>
          {words.importFromFile}
        </Button>
      )}
      {onDismiss !== undefined && (
        <Button variant="link" size="sm" onClick={onDismiss}>
          {words.dismiss}
        </Button>
      )}
    </span>
  );
}
