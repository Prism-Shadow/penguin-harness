/**
 * The box's slash commands. A slash opens their list wherever the caret is; running one takes only
 * its own word out of the text, and Escape closes the list for that word alone.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { AgentSummary, ModelInfo } from "@prismshadow/penguin-server/api";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import { S, skillSlashItems, useLocale } from "@prismshadow/penguin-web/internal";

import { toggled, type ComposerSwitches } from "../prompt-modes";
import { matchSlash, removeSlashToken } from "../slash-token";
import type { ListRead } from "./props";

export interface SlashCommand {
  cmd: string;
  desc: string;
  /** The mode it turns on: written before a message, it does so and leaves the rest. */
  modeName?: string;
  /**
   * Its list is not there: it is being read, or that failed and `run` reads it again. Run
   * meanwhile, the command opens it on arrival.
   */
  list?: ListRead["state"];
  run: () => void;
}

export function useCommands({
  text,
  textRef,
  caret,
  write,
  isOff,
  running,
  isSubagent,
  goalOn,
  toggleGoal,
  onCompact,
  models,
  modelsRead,
  openModels,
  agents,
  agentsRead,
  openAgents,
  skills,
  toggleSkill,
  switches,
}: {
  text: string;
  textRef: RefObject<string>;
  caret: number;
  write: (text: string) => void;
  /** No list opens now. */
  isOff: boolean;
  running: boolean;
  isSubagent: boolean;
  goalOn: boolean;
  toggleGoal: (on: boolean) => void;
  onCompact: (() => Promise<void>) | undefined;
  /** `/model` and `/agent` are for a conversation: there is no `open…` without one. */
  models: ModelInfo[] | undefined;
  modelsRead: ListRead | undefined;
  openModels: (() => void) | undefined;
  agents: AgentSummary[];
  agentsRead: ListRead | undefined;
  openAgents: (() => void) | undefined;
  skills: SkillMetadataItem[];
  toggleSkill: (name: string) => void;
  switches: ComposerSwitches | undefined;
}) {
  const { locale } = useLocale();
  const [index, setIndex] = useState(0);
  /** Where the word begins whose list Escape closed. */
  const [dismissed, setDismissed] = useState<number | null>(null);
  const token = isOff ? null : matchSlash(text, caret);
  /** The command run before its list was there, with the words and the focus it was run in. */
  const early = useRef<{ cmd: string; text: string; focus: Element | null } | null>(null);

  /** A command that takes its word out of the text, then acts. */
  const command = (cmd: string, desc: string, act: () => void): SlashCommand => ({
    cmd,
    desc,
    run: () => {
      write(token ? removeSlashToken(textRef.current, token) : "");
      act();
    },
  });
  /**
   * One that opens a list. While that is not there its row stays and says why: left out, the word
   * would go to the model as a message.
   */
  const opener = (
    cmd: string,
    desc: string,
    hasList: boolean,
    read: ListRead | undefined,
    open: (() => void) | undefined,
  ): SlashCommand[] => {
    if (!open || (!hasList && !read)) return [];
    if (hasList) return [command(cmd, desc, open)];
    const run = () => {
      early.current = { cmd, text: textRef.current, focus: document.activeElement };
      if (read!.state === "failed") read!.again();
    };
    return [{ cmd, desc, list: read!.state, run }];
  };
  const all: SlashCommand[] = running
    ? []
    : [
        ...(onCompact ? [command("/compact", S.chat.compact, () => void onCompact())] : []),
        ...(isSubagent ? [] : [command("/goal", S.chat.goalModeDesc, () => toggleGoal(!goalOn))]),
        ...opener("/model", S.chat.switchModel, !!models?.length, modelsRead, openModels),
        ...opener("/agent", S.chat.switchAgent, agents.length > 0, agentsRead, openAgents),
      ];
  for (const { cmd, desc, name } of skillSlashItems(skills, locale))
    all.push(command(cmd, desc, () => toggleSkill(name)));
  if (!running && !goalOn && !isSubagent && switches) {
    // A mode can't take over a command of the box or a Skill.
    const taken = new Set(["/compact", "/goal", "/model", "/agent", ...all.map(({ cmd }) => cmd)]);
    for (const { composerCommand, name, title, description } of switches.modes) {
      const cmd = `/${composerCommand}`;
      if (!composerCommand || taken.has(cmd)) continue;
      taken.add(cmd);
      const act = () => switches.onChange(toggled(switches.on, name));
      all.push({ ...command(cmd, description || title, act), modeName: name });
    }
  }

  const matches =
    token && token.start !== dismissed
      ? all.filter(({ cmd }) => cmd.startsWith(`/${token.query}`))
      : [];
  const active = Math.min(index, matches.length - 1);

  // The list has come for a command that waited for it. It opens only for someone who is still
  // there: not over other words, a closed menu, or a place the focus has gone to since.
  useEffect(() => {
    const waited = early.current;
    if (waited === null) return;
    const row = matches.find(({ cmd }) => cmd === waited.cmd);
    const isThere = text === waited.text && document.activeElement === waited.focus;
    if (row?.list !== undefined && isThere) return;
    early.current = null;
    if (row !== undefined && isThere) row.run();
  });
  useEffect(() => () => void (early.current = null), []);

  return {
    all,
    matches,
    active,
    setActive: setIndex,
    /** The text was edited, with the caret at `caret`. */
    onEdit: (value: string, caret: number) => {
      const next = value.includes("/") ? matchSlash(value, caret) : null;
      setIndex(0);
      setDismissed((start) => (start !== null && next?.start === start ? start : null));
    },
    /** A key pressed while the list is open; true when the list took it. */
    onKey: (e: KeyboardEvent): boolean => {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step !== 0) setIndex((i) => (i + step + matches.length) % matches.length);
      else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") matches[active]?.run();
      else if (e.key === "Escape") {
        e.stopPropagation();
        setDismissed(token?.start ?? null);
      } else return false;
      e.preventDefault();
      return true;
    },
  };
}
