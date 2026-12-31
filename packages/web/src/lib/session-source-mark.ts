/**
 * The source mark of a Session a program opened (the Agent API, a scheduled task or `penguin
 * run`), as a Kubai line icon, the set of every mark in that column, and the tooltip that names it
 * — the mark a sidebar row carries once the user has unarchived such a Session. The archive page and the archived stub name the source
 * in words instead, in a pill (programSource gives the source, `S.chat.sessionSource` the word).
 *
 * A scheduled task's run takes the calendar, not the alarm clock: the alarm is the separate mark
 * of a scheduled task still to fire into a conversation (the row's `scheduledLabel`), and one
 * row must never show two alarms that mean different things.
 */
import type { SessionInfo, SessionSource } from "@prismshadow/penguin-server/api";
import { isPageSource } from "@prismshadow/amsp/records";
import type { KubaiIconComponent } from "kubai-icons-react";
import { AnvilIcon, CalendarIcon, PlugIcon, TerminalIcon } from "kubai-icons-react/line";
import { S } from "./strings";

/** The sources a program opens a Session for: a person's, a subagent and a company Session are none of them. */
export type ProgramSource = Extract<SessionSource, "api" | "schedule" | "cli" | "workbench">;

const SOURCE_ICONS: Record<ProgramSource, KubaiIconComponent> = {
  api: PlugIcon,
  schedule: CalendarIcon,
  cli: TerminalIcon,
  workbench: AnvilIcon,
};

/** A row's source mark. */
export interface SourceMark {
  sourceIcon: KubaiIconComponent;
  sourceLabel: string;
}

/** The program that opened a Session; null for a person's conversation and any other. */
export function programSource(s: Pick<SessionInfo, "source">): ProgramSource | null {
  if (isProgramSource(s.source)) return s.source;
  // A Workbench page's own id (`PageSource`) is a workbench's: the page is what opened it.
  if (isPageSource(s.source)) return "workbench";
  return null;
}

/** The mark of a Session a program opened; null for any other. */
export function backgroundSourceMark(s: SessionInfo): SourceMark | null {
  const source = programSource(s);
  if (source === null) return null;
  return { sourceIcon: SOURCE_ICONS[source], sourceLabel: S.chat.sessionSource[source] };
}

function isProgramSource(source: SessionSource | undefined): source is ProgramSource {
  return source === "api" || source === "schedule" || source === "cli" || source === "workbench";
}
