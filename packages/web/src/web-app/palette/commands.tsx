/** The palette's commands, and the pages one can go to. */
import { useMemo } from "react";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { CalendarIcon } from "kubai-icons-react/line";
import { DRAFT_SESSION_ID } from "@prismshadow/penguin-library-session/web";
import { LineIcon } from "../../components/ui/group-list";
import { agentSettingsPath } from "../../lib/agent-location";
import { navKeysFor } from "../../lib/nav-pages";
import type { PaletteItem } from "../../lib/palette/palette-types";
import { requestSettings } from "../../lib/settings-request";
import { COMMAND_ICONS } from "../../lib/shortcuts/command-icons";
import { hasCommandHandler, runCommand } from "../../lib/shortcuts/dispatcher";
import type { CommandId } from "../../lib/shortcuts/types";
import { displayedBinding, useKeymap } from "../../lib/shortcuts/use-keymap";
import { S } from "../../lib/strings";
import { usePaletteCommands } from "../../rescue/palette";
import { useAuth } from "../../state/auth";
import { useLocale } from "../../state/locale";
import { agentDisplayName, useProject } from "../../state/project";
import { useWebAppPages } from "../contributions";
import { navPagesOf, pageTitle } from "../page-table";
import { DestinationIcon, pageApp } from "../sidebar/nav-icon";
import type { ShellActions } from "./shell-actions";

/** The shell's own commands, ahead of the palette's standing ones. */
const TOGGLES: ReadonlyArray<{ id: CommandId; words: string[] }> = [
  { id: "sidebar.toggle", words: ["sidebar", "侧栏", "侧边栏"] },
  { id: "dock.toggleRight", words: ["dock", "panel", "右侧"] },
  { id: "dock.toggleBottom", words: ["dock", "panel", "底部", "下侧"] },
  { id: "terminal.toggle", words: ["terminal", "shell", "终端"] },
  { id: "terminal.new", words: ["terminal", "shell", "终端"] },
  { id: "appearance.reset", words: ["theme", "font", "主题", "字体", "外观"] },
];

/** Scheduled tasks have no page of their own: they are one of the Agent's. */
export const schedulesItem = (agent: AgentSummary, go: (path: string) => void): PaletteItem => ({
  id: "cmd:schedules",
  title: S.commandPalette.goTo(S.agent.tabSchedules),
  name: S.agent.tabSchedules,
  detail: agentDisplayName(agent),
  keywords: ["schedule", "scheduled tasks", "cron", "timer", "定时任务", "计划任务"],
  icon: <LineIcon icon={CalendarIcon} />,
  run: () => go(agentSettingsPath(agent.agentId, null, "schedules")),
});

export function useShellCommands(actions: ShellActions): PaletteItem[] {
  const keymap = useKeymap();
  const standing = usePaletteCommands();
  const { currentAgent } = useProject();
  return useMemo(() => {
    // A toggle is offered while a surface answers it (a page without a dock has no dock toggle).
    const offered = TOGGLES.filter((t) => hasCommandHandler(t.id));
    return [
      {
        id: "cmd:new-chat",
        title: S.commandPalette.newChat,
        keywords: ["new chat", "conversation", "新对话"],
        icon: <LineIcon icon={COMMAND_ICONS["chat.new"]} />,
        shortcut: displayedBinding("chat.new"),
        run: () => {
          if (!runCommand("chat.new")) actions.go(`/chat/${DRAFT_SESSION_ID}`);
        },
      },
      {
        id: "cmd:settings",
        title: S.commandPalette.openSettings,
        keywords: ["settings", "preferences", "设置", "偏好"],
        icon: <LineIcon icon={COMMAND_ICONS["settings.open"]} />,
        shortcut: displayedBinding("settings.open"),
        run: () => requestSettings(),
      },
      ...(currentAgent === null ? [] : [schedulesItem(currentAgent, actions.go)]),
      ...offered.map((t): PaletteItem => ({
        id: `cmd:${t.id}`,
        title: S.shortcuts.commands[t.id],
        keywords: t.words,
        icon: <LineIcon icon={COMMAND_ICONS[t.id]} />,
        shortcut: displayedBinding(t.id),
        run: () => void runCommand(t.id),
      })),
      ...standing,
    ];
  }, [keymap, standing, currentAgent, actions]);
}

export function usePages(actions: ShellActions): PaletteItem[] {
  const all = useWebAppPages();
  const pages = useMemo(() => navPagesOf(all), [all]);
  const { user } = useAuth();
  const { locale } = useLocale();
  return useMemo(
    () =>
      navKeysFor(pages, user?.isAdmin === true).flatMap((key) => {
        const page = pages.find((p) => p.key === key);
        if (page === undefined) return [];
        const name = pageTitle(page, locale);
        return [
          {
            id: `page:${key}`,
            title: S.commandPalette.goTo(name),
            name,
            keywords: [page.title ?? key, page.titleZh ?? "", key],
            icon: <DestinationIcon name={page.icon ?? key} app={pageApp(key)} />,
            place: page.path,
            run: () => actions.go(page.path),
          },
        ];
      }),
    [pages, user?.isAdmin, locale, actions],
  );
}
