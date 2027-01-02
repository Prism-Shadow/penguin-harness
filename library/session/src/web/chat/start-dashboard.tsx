import { Fragment, useRef, useState } from "react";
import { appGlyphOf } from "@prismshadow/penguin-library-workbench/web/app-center/app-marks";
import type { ReactNode } from "react";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";

import {
  AppGlyphIcon,
  Dropdown,
  ICON_SIZE,
  ICONS,
  MenuItem,
  PenguinLogo,
  SearchInput,
  TextAction,
} from "@prismshadow/penguin-ui";
import {
  PENGUIN_LOGO_ON_LIGHT_URL,
  PENGUIN_LOGO_URL,
  S,
  VersionStamp,
  useLocale,
  useProject,
  useVersionInfo,
} from "@prismshadow/penguin-web/internal";

import { EXAMPLE_TASKS, type ExampleTaskId } from "./example-tasks";
import { PromptActionRow, type PromptAction } from "./prompt-action-row";
import { SavedPrompts } from "./saved-prompts";
import { publishableApps } from "./publishable-apps";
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
  return (
    <div className="ui-start anim-fade flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3 md:px-4">
      <div className="mx-auto my-auto w-full min-w-0 max-w-3xl shrink-0 py-4">
        <div data-slot="brand" className="mb-5 flex flex-col items-center gap-1 text-center">
          {/* The name is the logo's, not the theme's display title: one face, size and ink in every
              theme. Where the two do not fit on one line, the name moves under the mark. */}
          <div className="flex max-w-full flex-wrap items-center justify-center gap-3">
            <div data-slot="brand-mark" className="size-12 shrink-0">
              <PenguinLogo
                src={PENGUIN_LOGO_URL}
                srcOnLight={PENGUIN_LOGO_ON_LIGHT_URL}
                className="h-full w-full rounded-[24%]"
              />
            </div>
            <h1
              data-slot="title"
              className="site-ui-brand-name min-w-0 max-w-full whitespace-normal text-3xl"
            >
              <AppName />
            </h1>
          </div>
          <p className="text-sm text-fg-muted">{S.chat.start.tagline}</p>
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
 * The product's name with a break opportunity between its words ("Penguin" / "Harness"): one
 * word to a reader, but in a pane narrower than the name it breaks there instead of pushing the
 * page sideways.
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

/** The release footer: the running version and its build date, as the App info dialog shows them. */
function StartVersionLine() {
  const { locale } = useLocale();
  const { version } = useVersionInfo(true);
  return (
    <p
      data-slot="version"
      className="shrink-0 pb-1 pt-3 text-center text-xs tabular-nums text-fg-subtle"
    >
      {version === null ? (
        "\u00a0"
      ) : (
        <VersionStamp version={version.version} buildDate={version.buildDate} locale={locale} />
      )}
    </p>
  );
}

// ---------------------------------------------------------------------------
// Examples and shortcuts
// ---------------------------------------------------------------------------

const TASK_GLYPHS: Record<ExampleTaskId, string> = {
  buildApp: ICONS.appWindow,
  optimizeApp: ICONS.sparkles,
  publishApp: ICONS.upload,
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
 * The body of an app shortcut's menu: a search over the apps, each row filling the prompt
 * `promptOf` writes for it, the row whose prompt the composer holds checked.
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
  const listRef = useRef<HTMLDivElement>(null);
  const filtered = apps === null ? [] : filterAppShortcuts(apps, locale, query);
  const searchLabel = S.chat.start.appsSearchPlaceholder;
  return (
    <>
      <div className="border-b border-line-muted px-2 pb-1.5 pt-0.5">
        <SearchInput
          variant="menu"
          autoFocus
          value={query}
          onChange={setQuery}
          placeholder={searchLabel}
          aria-label={searchLabel}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              const first = listRef.current?.querySelector<HTMLElement>("button");
              if (first) {
                e.preventDefault();
                first.focus();
              }
            }
          }}
        />
      </div>
      <div ref={listRef} className="max-h-56 overflow-y-auto">
        {apps === null ? (
          error !== null ? (
            <p className="px-3 py-1.5 text-xs text-fg-muted">
              {error} <TextAction onClick={retry}>{S.common.retry}</TextAction>
            </p>
          ) : (
            <p className="px-3 py-1.5 text-xs text-fg-subtle">{S.common.loading}</p>
          )
        ) : apps.length === 0 ? (
          <p className="px-3 py-1.5 text-xs text-fg-subtle">{S.chat.start.appsEmptyHint}</p>
        ) : filtered.length === 0 ? (
          <p className="px-3 py-1.5 text-xs text-fg-subtle">{S.chat.start.appsNoMatch}</p>
        ) : (
          filtered.map((app) => {
            const title = appShortcutTitle(app, locale);
            const on = exampleText !== null && promptOf(app) === exampleText;
            return (
              <MenuItem
                key={`${app.agentId}/${app.workbenchId}`}
                density="sm"
                aria-pressed={on}
                checked={on}
                onSelect={() => onPick(app)}
                glyph={
                  // The app's bare mark, as every app entry outside the App Center draws it.
                  <AppGlyphIcon
                    glyph={appGlyphOf(app)}
                    image={app.icon ?? null}
                    size={ICON_SIZE.inlineGlyph}
                    className="text-fg-subtle"
                  />
                }
                label={
                  <>
                    <span>{title}</span>{" "}
                    <span className="text-fg-subtle">
                      {app.agentName} / {app.workbenchId}
                    </span>
                  </>
                }
              />
            );
          })
        )}
      </div>
    </>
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
  const unpublished: ProjectApps = {
    ...appList,
    apps: appList.apps === null ? null : publishableApps(appList.apps),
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
        menu: true,
        expanded: open,
        glyph: current ? ICONS.check : TASK_GLYPHS[id],
        run: () => setOpenMenu(open ? null : id),
        wrap: (button) => (
          <Dropdown
            button={button}
            open={open}
            setOpen={(next) => setOpenMenu(next ? id : null)}
            portal={{ direction: "down", align: "left" }}
            menuClass="w-[26rem]"
            className="min-w-0 max-w-full"
          >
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
          </Dropdown>
        ),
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
      glyph: current ? ICONS.check : TASK_GLYPHS[task.id],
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
