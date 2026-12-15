import { Fragment, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";

import { AppWindowIcon, CheckIcon, SparklesIcon, UploadIcon } from "lucide-react";
import {
  Button,
  Command,
  CommandInput,
  CommandItem,
  CommandList,
  Link,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
} from "@prismshadow/penguin-kit";
import { PenguinLogo } from "@prismshadow/penguin-ui";
import {
  PENGUIN_LOGO_URL,
  S,
  VersionStamp,
  openAppInfo,
  useLocale,
  useProject,
  useUpdateFlow,
  useVersionInfo,
  versionBadgeFor,
} from "@prismshadow/penguin-web/internal";
import { TileIcon } from "@prismshadow/penguin-web/internal-hub";

import { EXAMPLE_TASKS, type ExampleTaskId } from "./example-tasks";
import { PromptActionRow, type PromptAction } from "./prompt-action-row";
import { SavedPrompts } from "./saved-prompts";
import { useProjectApps, type ProjectApps } from "./use-project-apps";

export interface StartDashboardProps {
  /** The composer and the pills under it: set between the brand and the examples. */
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
  const { scrollRef, blockRef } = useRestingCentre();
  return (
    <div
      ref={scrollRef}
      className="ui-start flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3 md:px-4"
    >
      {/* Centred at rest, then held there: its top margin is set from the block's resting height
          (useRestingCentre), and the space under it is the auto margin. */}
      <div ref={blockRef} className="mx-auto mb-auto w-full min-w-0 max-w-3xl shrink-0 py-4">
        <div
          data-slot="brand"
          className="@container/brand mb-5 flex flex-col items-center gap-1 text-center"
        >
          <div className="flex max-w-full items-center justify-center gap-2 @sm/brand:gap-3">
            <div
              data-slot="brand-mark"
              className="size-7 shrink-0 @3xs/brand:size-8 @xs/brand:size-10 @sm/brand:size-12"
            >
              <PenguinLogo src={PENGUIN_LOGO_URL} className="h-full w-full rounded-[24%]" />
            </div>
            <h1
              data-slot="title"
              className="min-w-0 text-start text-xl font-semibold leading-tight tracking-tight wrap-anywhere @3xs/brand:text-2xl @xs/brand:text-3xl @sm/brand:text-4xl"
            >
              <AppName />
            </h1>
          </div>
        </div>
        {composer}
        <ExamplesSection
          ready={skillsLoaded}
          fill={fill}
          exampleText={exampleText}
          readComposerText={readComposerText}
          projectId={activeProjectId}
          machineId={machineId}
        />
      </div>
      <StartVersionLine />
    </div>
  );
}

/**
 * Holds the start block where centring puts it at rest. Centred with auto margins, the block
 * would rise by half of anything that opens inside it: the slash or Agent list (one keystroke)
 * moved the logo and the line being typed by about 74px. Here the top margin is computed from the
 * block's resting height, its height less the open list's (`[data-composer-list]`), so the logo
 * and the text line stay where they are and the list only pushes down what follows it. The floor
 * of 0 keeps a short pane (the dock, a phone) scrolling rather than clipping. Re-measured when the
 * pane or the block resizes.
 */
function useRestingCentre() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const blockRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const block = blockRef.current;
    if (!scroll || !block || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const style = getComputedStyle(scroll);
      const room =
        scroll.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      let others = 0;
      for (const child of Array.from(scroll.children)) {
        if (child === block) continue;
        const margins = getComputedStyle(child);
        others +=
          (child as HTMLElement).offsetHeight +
          parseFloat(margins.marginTop) +
          parseFloat(margins.marginBottom);
      }
      const list = block.querySelector<HTMLElement>("[data-composer-list]");
      const resting = block.offsetHeight - (list?.offsetHeight ?? 0);
      block.style.marginTop = `${Math.max(0, Math.floor((room - others - resting) / 2))}px`;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroll);
    observer.observe(block);
    return () => observer.disconnect();
  }, []);
  return { scrollRef, blockRef };
}

/**
 * The product's name with a break opportunity between its words ("Penguin" / "Harness"): one
 * word to a reader, but a display title too wide for a phone column at the largest text size
 * breaks there instead of pushing the page sideways.
 */
function AppName() {
  const words = S.appName.split(/(?=[A-Z])/);
  return words.map((word, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {word}
    </Fragment>
  ));
}

/** The release footer uses the same build date and update action as the account menu. */
function StartVersionLine() {
  const { locale } = useLocale();
  const { version } = useVersionInfo(true);
  return (
    <p data-slot="version" className="shrink-0 pb-1 pt-3 text-center text-xs text-muted-foreground">
      {version === null ? (
        "\u00a0"
      ) : (
        <>
          <VersionStamp version={version.version} buildDate={version.buildDate} locale={locale} />
          <VersionBadge />
        </>
      )}
    </p>
  );
}

/**
 * Superscript "new version" hint after the version: the kit's standalone link, small and raised
 * via align-super — deliberately not a pill, which read as a button. A button into the App info
 * dialog, the one the sidebar's App info row opens. Its label never wraps; it is set off by an en
 * space rather than a margin, so where it has to start the next line it starts at the line's left
 * edge (a space at the end of a line hangs, a margin would indent it).
 *
 * The version's superscript, worded by where the update flow stands. Its tooltip and name carry
 * the App info row's own sentence, so the two surfaces say the same thing about a release.
 */
function VersionBadge() {
  const { mode, flow } = useUpdateFlow();
  const badge = versionBadgeFor(flow);
  if (mode === "none" || badge === null) return null;
  const text =
    badge === "available"
      ? S.update.newVersionBadge
      : badge === "downloading"
        ? S.update.badgeDownloading
        : S.update.badgeReady;
  const note =
    flow.kind === "available"
      ? S.update.newVersion(flow.version)
      : flow.kind === "downloading"
        ? S.update.rowDownloading(flow.version, flow.percent)
        : flow.kind === "ready"
          ? S.update.restartToUpdate(flow.version)
          : text;
  return (
    <>
      {"\u2002"}
      <Tooltip>
        <TooltipTrigger
          render={
            <Link
              variant="standalone"
              className="align-super text-xs leading-4 whitespace-nowrap"
              // kit-native: the kit's Link rendered as a button (its documented `render`): it opens the App info dialog, not a URL
              render={<button type="button" onClick={openAppInfo} aria-label={note} />}
            />
          }
        >
          {text}
        </TooltipTrigger>
        <TooltipContent>{note}</TooltipContent>
      </Tooltip>
    </>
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
