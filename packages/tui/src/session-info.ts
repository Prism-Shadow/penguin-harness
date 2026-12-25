/**
 * Pure formatter for the TUI `/session` inspection command: summarizes active or lazy Session
 * identity, Project/Agent, model, thinking level, approval mode, Workspace, server connection,
 * composer modes, and live context/token/elapsed usage.
 */
import {
  humanizeTokens,
  type Messages,
  type ModelsResponse,
} from "@prismshadow/penguin-server/cli";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import { humanizeDuration, type Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import {
  activeApprovalMode,
  activeModelLabel,
  activeThinkingDisplay,
  activeWorkspace,
} from "./chrome.js";
import type { PluginModeDescriptor } from "./commands.js";
import type { TuiCopy } from "./copy.js";

export interface SessionDetailsInput {
  readonly session: InteractiveSession;
  readonly transcript: Transcript;
  readonly cachedModels: ModelsResponse | undefined;
  readonly pluginModes: readonly PluginModeDescriptor[];
  readonly remote: boolean;
  readonly resumeCommand: string;
  readonly t: Messages;
  readonly copy: TuiCopy;
}

/** Builds a localized multi-line summary of the active or pending TUI Session. */
export function formatSessionDetails(input: SessionDetailsInput): string {
  const { session, transcript, cachedModels, pluginModes, remote, resumeCommand, t, copy } = input;
  const info = copy.sessionInfo;
  const sep = copy.locale === "zh" ? "：" : ": ";
  const joiner = copy.locale === "zh" ? "，" : ", ";
  const line = (label: string, value: string): string => `  ${label}${sep}${value}`;

  const state = transcript.snapshot();
  const live = session.session;
  const lines: string[] = [info.title];

  if (live !== null) {
    lines.push(line(info.sessionLabel, live.sessionId));
    if (live.title?.trim()) {
      lines.push(line(info.titleLabel, live.title.trim()));
    }
  } else {
    lines.push(line(info.sessionLabel, info.notStarted));
  }

  const rawStatus = state.status !== "idle" ? state.status : (live?.status ?? "idle");
  const statusLabel =
    rawStatus === "running"
      ? info.statusRunning
      : rawStatus === "compacting"
        ? info.statusCompacting
        : info.statusIdle;
  lines.push(line(info.statusLabel, statusLabel));

  lines.push(line(info.projectLabel, session.projectId));
  lines.push(line(info.agentLabel, live?.agentId ?? session.agentId));
  lines.push(line(info.modelLabel, activeModelLabel(session, cachedModels, t)));

  const thinking = activeThinkingDisplay(session, transcript) ?? session.thinkingLevelLabel();
  lines.push(line(info.thinkingLabel, thinking));

  const approval = activeApprovalMode(session);
  if (approval) {
    lines.push(line(info.approvalLabel, approval));
  }

  lines.push(line(info.workspaceLabel, activeWorkspace(session)));

  const connection = session.banner.connectionLabel;
  if (connection) {
    lines.push(
      line(
        info.connectionLabel,
        remote ? `${connection} (${info.connectionRemoteTag})` : connection,
      ),
    );
  }

  if (session.composerModes.size > 0) {
    const modes = [...session.composerModes].map(
      (name) => pluginModes.find((m) => m.name === name)?.command ?? name,
    );
    lines.push(line(info.modesLabel, copy.notices.composerModesActive(modes)));
  }

  const usage = state.usage;
  const usageParts: string[] = [];
  const hasMainContext = usage.hasMainContext === true || usage.contextNow > 0;
  if (hasMainContext) {
    const ctxText =
      usage.contextWindow !== undefined
        ? `${humanizeTokens(usage.contextNow)}/${humanizeTokens(usage.contextWindow)}${
            usage.contextPercent !== undefined ? ` (${usage.contextPercent}%)` : ""
          }`
        : humanizeTokens(usage.contextNow);
    usageParts.push(info.usageContext(ctxText));
  }
  if (usage.totalTokens > 0 || usage.hasUsage) {
    usageParts.push(info.usageTokens(humanizeTokens(usage.totalTokens)));
  }
  if (usage.sessionElapsedMs > 0) {
    usageParts.push(info.usageElapsed(humanizeDuration(usage.sessionElapsedMs)));
  }
  lines.push(
    line(info.usageLabel, usageParts.length > 0 ? usageParts.join(joiner) : info.usageNone),
  );

  const resumeHint = session.resumeHintCommand(resumeCommand);
  if (resumeHint !== null) {
    lines.push(line(info.resumeLabel, resumeHint));
  }

  return lines.join("\n");
}
