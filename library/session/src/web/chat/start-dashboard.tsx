import { useState } from "react";
import type { ReactNode } from "react";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";

import { AppWindowIcon, CheckIcon, SparklesIcon, UploadIcon } from "lucide-react";
import {
  Button,
  Command,
  CommandInput,
  CommandItem,
  CommandList,
  Truncate,
} from "@prismshadow/penguin-kit";
import { PenguinLogo } from "@prismshadow/penguin-ui";
import {
  PENGUIN_LOGO_URL,
  S,
  useLocale,
  useProject,
  useWaitingChats,
  WaitingChats,
} from "@prismshadow/penguin-web/internal";
import { TileIcon } from "@prismshadow/penguin-web/internal-hub";

import { EXAMPLE_TASKS, type ExampleTaskId } from "./example-tasks";
import { PromptActionRow, type PromptAction } from "./prompt-action-row";
import { SavedPrompts } from "./saved-prompts";
import { useProjectApps, type ProjectApps } from "./use-project-apps";
import { ComposerFooter } from "./body/composer-footer";

export interface StartDashboardProps {
  /** The message box and its row: pinned at the page's foot, where a conversation has it. */
  composer: ReactNode;
  /** Whether the Agent's Skills have been read: until then nothing knows what a fill would pin. */
  skillsLoaded: boolean;
  /** Put a prompt in the composer with the Skills it pins; nothing is sent. */
  fill: (prompt: string, skills: readonly string[]) => void;
  /** Current accepted example text, cleared when the draft is edited. */
  exampleText?: string | null;
  /** The composer's text at this moment: a new shortcut starts from it. */
  readComposerText: () => string;
  /** Current Project id for listing existing apps in the "Optimize App" menu. */
  projectId?: string | null;
  /** Machine id of the draft's workspace, when targeting a remote machine. */
  machineId?: string | null;
}

export function StartDashboard({
  composer,
  skillsLoaded,
  exampleText = null,
  fill,
  readComposerText,
  projectId,
  machineId = null,
}: StartDashboardProps) {
  const { currentProject } = useProject();
  const activeProjectId = projectId ?? currentProject?.projectId ?? null;
  return (
    // `ui-start`: the whole start page, the composer included (the theme hook).
    <div data-prompt-input-room="" className="group/start ui-start relative flex min-h-0 flex-1 flex-col">
      {/* The conversation's transcript before its first message: the region a conversation
          scrolls in, holding the mark, the one line and the quick starts, centred in the room
          above the composer. They leave with the page once the first message is sent. */}
      <div
        data-slot="start"
        data-fold-scroller=""
        data-prompt-input-page=""
        className="isolate flex min-h-0 flex-1 flex-col overflow-y-auto px-4 scrollbar-thin [scrollbar-gutter:stable] md:px-6"
      >
        <div className="mx-auto my-auto flex w-full max-w-3xl min-w-0 flex-col items-center gap-6 py-8">
          {/* A calm mark and one line: the app's tile lifted as a card (shadow-4, the soft
              edge), the same in both modes, and the question the composer answers. */}
          <div data-slot="brand" className="flex flex-col items-center gap-4 text-center">
            <div
              data-slot="brand-mark"
              role="img"
              aria-label={S.appName}
              className="size-12 shrink-0 overflow-hidden rounded-[24%] bg-card shadow-4 ring-1 ring-edge-soft"
            >
              <PenguinLogo src={PENGUIN_LOGO_URL} className="h-full w-full" />
            </div>
            <h1
              data-slot="title"
              className="max-w-full text-2xl leading-tight font-medium tracking-tight text-balance wrap-anywhere"
            >
              {S.chat.start.greeting}
            </h1>
          </div>
          <ExamplesSection
            ready={skillsLoaded}
            fill={fill}
            exampleText={exampleText}
            readComposerText={readComposerText}
            projectId={activeProjectId}
            machineId={machineId}
          />
        </div>
      </div>
      {/* The conversation's foot, as in every conversation (ComposerFooter): what waits on the
          person just above the composer, then the message box and its row. */}
      <ComposerFooter>
        <WaitingRow />
        {composer}
      </ComposerFooter>
    </div>
  );
}

/**
 * The home speaks about other work only when it needs the person: one row, just above the
 * composer and on its edges, while a conversation waits on an approval. Nothing waiting, it takes
 * no room: the foot grows upward, so the composer under it never moves.
 */
function WaitingRow() {
  return (
    <div data-slot="waiting" className="mb-2 flex w-full empty:hidden">
      <WaitingChats
        chats={useWaitingChats()}
        className="rounded-[calc(var(--radius-2xl)+var(--spacing))]"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Examples and shortcuts
// ---------------------------------------------------------------------------

const TASK_GLYPHS: Record<ExampleTaskId, ReactNode> = {
  buildApp: <AppWindowIcon />,
  optimizeApp: <SparklesIcon />,
  publishApp: <UploadIcon />,
};

/** The shortcuts that open a list of the Project's apps and fill a prompt naming the one picked. */
type AppTaskId = Extract<ExampleTaskId, "optimizeApp" | "publishApp">;

const isAppTask = (id: ExampleTaskId): id is AppTaskId =>
  id === "optimizeApp" || id === "publishApp";

export function appShortcutTitle(
  app: Pick<AppCenterShortcut, "title" | "titleZh">,
  locale: string,
): string {
  return locale.startsWith("zh") ? (app.titleZh ?? app.title) : app.title;
}

export function filterAppShortcuts(
  apps: readonly AppCenterShortcut[],
  locale: string,
  query: string,
): AppCenterShortcut[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...apps];
  return apps.filter((app) => {
    const title = appShortcutTitle(app, locale).toLowerCase();
    return (
      title.includes(q) ||
      app.title.toLowerCase().includes(q) ||
      (app.titleZh?.toLowerCase().includes(q) ?? false) ||
      app.workbenchId.toLowerCase().includes(q) ||
      app.agentName.toLowerCase().includes(q) ||
      app.agentId.toLowerCase().includes(q)
    );
  });
}

/**
 * The body of an app shortcut's list: a search over the apps, each row filling the prompt
 * `promptOf` writes for it, the row whose prompt the composer holds checked. The kit's Command:
 * the arrows walk the rows from the search box and Enter picks; the filtering is ours, so an app
 * matches by either title, its id or its Agent.
 */
function AppPickList({
  list: { apps, error, retry },
  locale,
  exampleText,
  promptOf,
  onPick,
}: {
  list: ProjectApps;
  locale: string;
  exampleText: string | null;
  promptOf: (app: AppCenterShortcut) => string;
  onPick: (app: AppCenterShortcut) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = apps === null ? [] : filterAppShortcuts(apps, locale, query);
  const searchLabel = S.chat.start.appsSearchPlaceholder;
  const note = (text: ReactNode) => (
    <p className="px-3 py-2 text-xs text-muted-foreground">{text}</p>
  );
  return (
    <Command shouldFilter={false} className="max-h-72">
      <CommandInput
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder={searchLabel}
        aria-label={searchLabel}
      />
      {apps === null ? (
        error !== null ? (
          note(
            <>
              {error}{" "}
              <Button variant="link" size="xs" className="h-auto p-0 text-xs" onClick={retry}>
                {S.common.retry}
              </Button>
            </>,
          )
        ) : (
          note(S.common.loading)
        )
      ) : apps.length === 0 ? (
        note(S.chat.start.appsEmptyHint)
      ) : filtered.length === 0 ? (
        note(S.chat.start.appsNoMatch)
      ) : (
        <CommandList>
          {filtered.map((app) => {
            const title = appShortcutTitle(app, locale);
            const on = exampleText !== null && promptOf(app) === exampleText;
            const key = `${app.agentId}/${app.workbenchId}`;
            return (
              <CommandItem
                key={key}
                value={key}
                data-checked={on}
                aria-checked={on}
                onSelect={() => onPick(app)}
              >
                {/* One drawing for every row: the app's own icon on its tile, or the seeded
                    default tile (D2), as the sidebar and the App Center draw it. */}
                <span aria-hidden className="flex size-4 shrink-0">
                  <TileIcon shortcut={app} size={16} />
                </span>
                {/* One line per row: the title keeps its words first, the Agent / id after it
                    gives way; each carries its full text as a title while cut. */}
                <span className="flex min-w-0 flex-1 gap-1.5 whitespace-nowrap">
                  <Truncate className="shrink-0">{title}</Truncate>{" "}
                  <Truncate className="flex-1 text-muted-foreground">
                    {`${app.agentName} / ${app.workbenchId}`}
                  </Truncate>
                </span>
              </CommandItem>
            );
          })}
        </CommandList>
      )}
    </Command>
  );
}

function ExamplesSection({
  ready,
  exampleText,
  fill,
  readComposerText,
  projectId,
  machineId,
}: {
  ready: boolean;
  exampleText: string | null;
  fill: (prompt: string, skills: readonly string[]) => void;
  readComposerText: () => string;
  projectId: string | null;
  machineId: string | null;
}) {
  const { locale } = useLocale();
  const appList = useProjectApps(projectId, machineId);
  // An app a library plugin installed is published already: it is not offered for publishing.
  const unpublished: ProjectApps = {
    ...appList,
    apps: appList.apps?.filter((app) => app.plugin === undefined) ?? null,
  };
  const [openMenu, setOpenMenu] = useState<AppTaskId | null>(null);

  const actions: PromptAction[] = EXAMPLE_TASKS.map((task) => {
    if (isAppTask(task.id)) {
      const id = task.id;
      const copy = S.chat.exampleTasks[id];
      const list = id === "publishApp" ? unpublished : appList;
      const promptOf = (app: AppCenterShortcut) =>
        copy.promptFor(appShortcutTitle(app, locale), app.agentId, app.workbenchId);
      const current =
        exampleText !== null && (list.apps ?? []).some((app) => promptOf(app) === exampleText);
      const open = openMenu === id;
      return {
        id,
        label: copy.label,
        hint: copy.desc,
        slot: "suggestion",
        current,
        disabled: !ready,
        glyph: current ? <CheckIcon /> : TASK_GLYPHS[id],
        run: () => setOpenMenu(open ? null : id),
        menu: {
          open,
          onOpenChange: (next) => setOpenMenu(next ? id : null),
          content: (
            <AppPickList
              list={list}
              locale={locale}
              exampleText={exampleText}
              promptOf={promptOf}
              onPick={(app) => {
                setOpenMenu(null);
                fill(promptOf(app), task.skills);
              }}
            />
          ),
        },
      };
    }
    const copy = S.chat.exampleTasks[task.id];
    const current = copy.prompt === exampleText;
    return {
      id: task.id,
      label: copy.label,
      hint: copy.desc,
      slot: "suggestion",
      current,
      disabled: !ready,
      glyph: current ? <CheckIcon /> : TASK_GLYPHS[task.id],
      run: () => fill(copy.prompt, task.skills),
    };
  });

  return (
    <SavedPrompts
      locale={locale}
      exampleText={exampleText}
      readComposerText={readComposerText}
      onFill={(prompt) => fill(prompt, [])}
      renderActions={(saved, manage) => (
        <PromptActionRow prompts={[...actions, ...saved]} manage={manage} />
      )}
    />
  );
}
