/**
 * Settings › Plugins and Settings › Agent sandbox, with the pages under them.
 *
 * Plugins is a directory: where plugins install from (sub-page `sources`), the members' requests to
 * run a plugin's server module (`requests`, with the count waiting), then one row per plugin with
 * options for this viewer (lib/plugin-pages.ts), each opening that plugin's page
 * (`/settings/plugins/<package>`) — no sidebar entry per plugin. A page a module contributed with
 * no category and no plugin is a row there too, and opens the same way by its key.
 *
 * The Agent sandbox page holds the sandbox's own settings group, then a row per sandbox backend
 * (bwrap, seatbelt, wsl, dsh: the sandbox-* plugins), each opening that plugin's page under the
 * sandbox (`/settings/sandbox/<package>`) rather than under Plugins. A backend's page asked for
 * under Plugins (an old `plugin:<package>` key, the sandbox's own check rows) is sent there.
 *
 * The plugin pages are known once this server's plugin library (and, for an admin, its plugin
 * settings) have answered; until then a page that may be one waits rather than falling back.
 */
import { useCallback, useMemo, type ComponentProps, type ReactNode } from "react";
import { Navigate, useNavigate } from "react-router";
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import { webLocale } from "@prismshadow/penguin-web-plugin";
import { Badge, Skeleton, cn } from "@prismshadow/penguin-kit";
import {
  S,
  localizedText,
  settingsPath,
  settingsRequestPath,
  useSessionsIfAny,
} from "@prismshadow/penguin-web/internal";
import { entryPlugin, isSandboxBackend, pluginPages, type PluginPage } from "./lib/plugin-pages";
import { usePluginPagesIndex, type MarketHoldings } from "./plugin-pages-index";
import { ModuleRequestsPage, useModuleRequestsWaiting } from "./module-requests-page";
import { PluginPageBody, PluginPageIcon, pluginVersionLabel } from "./plugin-page";
import { PluginsSection, SettingsUnread } from "./plugins-section";
import { HandIcon, PackageIcon } from "kubai-icons-react/line";
import { useSectionProps } from "./section-props";
import { LIT_ROWS, SettingsCard, SettingsLinkRow, pageIcon } from "./settings-kit";
import { contributedVisible, useSettingsModel, type SettingsModel } from "./settings-model";
import { SubPageHero } from "./settings-heroes";
import { settingsReturnPath } from "./settings-runtime";

export type { MarketHoldings };

type Page = PluginPage<SettingsSectionCode>;

/**
 * This viewer's plugin pages, null until the library (and an admin's plugin settings) answered; why
 * those settings could not be read (`failed`), and a way to ask for them again.
 */
export function usePluginPages(
  model: SettingsModel,
  market?: MarketHoldings,
): {
  pages: Page[] | null;
  failed?: string | undefined;
  retry?: (() => Promise<void>) | undefined;
  /** The plugins each connected machine has settings of, as it has answered (an administrator's). */
  machines: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const locale = webLocale();
  const isAdmin = model.viewer.isAdmin;
  const machineIds = useSessionsIfAny()?.machineIds;
  const index = usePluginPagesIndex(
    market === undefined || market.library !== null,
    isAdmin,
    machineIds,
    market,
  );
  const pages = useMemo(
    () =>
      index === null
        ? null
        : pluginPages({ isAdmin, locale, sections: model.contributed, ...index }),
    [index, isAdmin, locale, model.contributed],
  );
  const machines = useMemo(
    () =>
      new Map(
        (index?.machines ?? []).map(({ machine, entries }) => [
          machine,
          new Set(entries.flatMap((entry) => entryPlugin(entry, entries) ?? [])),
        ]),
      ),
    [index],
  );
  return { pages, failed: index?.failed, retry: index?.retry, machines };
}

/**
 * The address of a plugin's own options for this viewer, on this server or (`machineId`) on a
 * connected machine; null for a plugin that has none there, and until the plugin pages are known.
 * `market`: what the plugin market has read of the servers.
 */
export function usePluginOptionPaths(
  market: MarketHoldings,
): (pkg: string, machineId: string | null) => string | null {
  const { pages, machines } = usePluginPages(useSettingsModel(), market);
  return useCallback(
    (pkg, machineId) => {
      const here = pages?.some((p) => p.package === pkg && p.machine === undefined) === true;
      if (machineId === null ? !here : machines.get(machineId)?.has(pkg) !== true) return null;
      return settingsPath(
        { category: isSandboxBackend(pkg) ? "sandbox" : "plugins", sub: [pkg] },
        machineId === null ? undefined : { machine: machineId },
      );
    },
    [pages, machines],
  );
}

/** The line under a plugin's name in a list: what it is, else what its row opens. */
const pluginLine = (page: Page) => page.line ?? S.settingsPage.pluginOptions;

/** The top of a plugin's page: its icon, its name, what it is and its version. */
function PluginHero({ page }: { page: Page }) {
  const locale = webLocale();
  const item = page.library;
  const about =
    item === undefined || item.description === ""
      ? page.line
      : localizedText(locale, item.description, item.descriptionZh);
  const version = pluginVersionLabel(page);
  return (
    <SubPageHero
      icon={<PluginPageIcon page={page} size={40} />}
      title={page.title}
      description={about}
    >
      {version !== undefined && (
        <Badge variant="outline" className="font-mono font-normal tabular-nums">
          {version}
        </Badge>
      )}
    </SubPageHero>
  );
}

/** While the plugin pages are not known yet. */
function Waiting() {
  return <Skeleton className="h-40 w-full rounded-xl" />;
}

/** One plugin page, under Plugins or under the sandbox; on `machine` when the address names one. */
function PluginSubPage({
  page,
  machine,
  model,
}: {
  page: Page;
  machine: string | null;
  model: SettingsModel;
}) {
  const at = machine === null ? page : { ...page, machine };
  return (
    <>
      <PluginHero page={page} />
      <PluginPageBody key={page.key} page={at} isAdmin={model.viewer.isAdmin} />
    </>
  );
}

/** A contributed page of its own (no category, no plugin), opened from the directory. */
function StandalonePage({ sectionKey, model }: { sectionKey: string; model: SettingsModel }) {
  const props = useSectionProps(sectionKey);
  const section = model.contributed.find(
    (s) => s.data.key === sectionKey && contributedVisible(s, model.viewer),
  );
  if (section === undefined) return <Navigate replace to={settingsPath({ category: "plugins" })} />;
  const { Body } = section.code;
  return (
    <>
      <SubPageHero
        icon={section.data.icon}
        title={section.code.label()}
        description={section.code.info?.()}
      />
      <div
        data-settings-anchor={section.data.key}
        className={cn("flex scroll-mt-6 flex-col gap-6", LIT_ROWS)}
      >
        <Body {...props} />
      </div>
    </>
  );
}

export function PluginsDirectory({
  sub,
  machine,
  model,
  hero,
}: {
  sub: readonly string[];
  machine: string | null;
  model: SettingsModel;
  /** The category's hero, drawn on the directory itself. */
  hero: ReactNode;
}) {
  const { pages, failed, retry } = usePluginPages(model);
  const isAdmin = model.viewer.isAdmin;
  const waiting = useModuleRequestsWaiting(isAdmin);
  const head = sub[0];

  if (head === "sources" && isAdmin) {
    return (
      <>
        <SubPageHero
          icon="pluginSources"
          title={S.settings.pluginsTitle}
          description={S.settings.pluginSourcesInfo}
        />
        <PluginsSection host="sources" machine={machine} />
      </>
    );
  }
  if (head === "requests" && isAdmin) {
    return (
      <>
        <SubPageHero
          icon="moduleRequests"
          title={S.settings.moduleRequests.title}
          description={S.settings.moduleRequests.info}
        />
        <ModuleRequestsPage />
      </>
    );
  }
  if (head !== undefined) {
    const pkg = sub.join("/");
    if (pages === null) return <Waiting />;
    const page = pages.find((p) => p.package === pkg);
    if (page === undefined) return <StandalonePage sectionKey={pkg} model={model} />;
    if (isSandboxBackend(pkg)) {
      return <Navigate replace to={settingsPath({ category: "sandbox", sub: [pkg] })} />;
    }
    return <PluginSubPage page={page} machine={machine} model={model} />;
  }

  const standalone = model.contributed.filter(
    (s) =>
      s.data.group !== "plugin" &&
      s.data.category === undefined &&
      contributedVisible(s, model.viewer),
  );
  const listed = (pages ?? []).filter((p) => !isSandboxBackend(p.package));
  return (
    <>
      {hero}
      {isAdmin && (
        <SettingsCard title={S.settingsPage.sections.installRun}>
          <SettingsLinkRow
            anchor="plugin-sources"
            icon={PackageIcon}
            label={S.settings.pluginsTitle}
            description={S.settings.pluginsInfo}
            to={settingsPath({ category: "plugins", sub: ["sources"] })}
          />
          <SettingsLinkRow
            anchor="module-requests"
            icon={HandIcon}
            label={S.settings.moduleRequests.title}
            description={S.settings.moduleRequests.info}
            to={settingsPath({ category: "plugins", sub: ["requests"] })}
            {...(waiting > 0
              ? {
                  value: (
                    <Badge variant="secondary" className="tabular-nums">
                      {waiting > 99 ? "99+" : waiting}
                    </Badge>
                  ),
                  ariaLabel: S.settings.moduleRequests.waitingCount(waiting),
                }
              : {})}
          />
        </SettingsCard>
      )}
      {failed !== undefined && retry !== undefined && (
        <SettingsUnread name={S.plugins.thisServer} reason={failed} onRetry={retry} />
      )}
      {pages === null ? (
        <Waiting />
      ) : (
        <>
          {listed.length > 0 && (
            <SettingsCard title={S.settings.groupPlugins}>
              {listed.map((page) => (
                <SettingsLinkRow
                  key={page.key}
                  label={page.title}
                  description={pluginLine(page)}
                  media={<PluginPageIcon page={page} size="fill" />}
                  value={pluginVersionLabel(page)}
                  to={settingsPath({ category: "plugins", sub: [page.package] })}
                />
              ))}
            </SettingsCard>
          )}
          {/* Line icons, so not among the plugins' own: one list has one kind of icon. */}
          {standalone.length > 0 && (
            <SettingsCard title={listed.length > 0 ? undefined : S.settings.groupPlugins}>
              {standalone.map(({ data, code }) => (
                <SettingsLinkRow
                  key={data.key}
                  label={code.label()}
                  description={code.info?.() || S.settingsPage.pluginOptions}
                  icon={pageIcon(data.icon).line}
                  to={settingsPath({ category: "plugins", sub: [data.key] })}
                />
              ))}
            </SettingsCard>
          )}
        </>
      )}
    </>
  );
}

export function SandboxPages({
  sub,
  machine,
  model,
  hero,
}: {
  sub: readonly string[];
  machine: string | null;
  model: SettingsModel;
  hero: ReactNode;
}) {
  const { pages, retry } = usePluginPages(model);
  if (sub.length > 0) {
    const pkg = sub.join("/");
    if (pages === null) return <Waiting />;
    const page = pages.find((p) => p.package === pkg);
    if (page === undefined) return <Navigate replace to={settingsPath({ category: "sandbox" })} />;
    return <PluginSubPage page={page} machine={machine} model={model} />;
  }
  return (
    <>
      {hero}
      <SandboxGroup machine={machine} retry={retry} />
      <SandboxBackends pages={sandboxBackends(pages)} />
    </>
  );
}

/** The sandbox's own settings, on the machine they are asked for. */
export function SandboxGroup({
  machine,
  retry,
  layout,
  waiting,
}: {
  machine: string | null;
  /** Reads the plugin pages again, with the settings that could not be read. */
  retry?: (() => Promise<void>) | undefined;
} & Pick<NonNullable<ComponentProps<typeof PluginsSection>>, "layout" | "waiting">) {
  const navigate = useNavigate();
  return (
    <PluginsSection
      host="sandbox"
      machine={machine}
      {...(retry !== undefined ? { onRetry: retry } : {})}
      {...(layout !== undefined ? { layout } : {})}
      waiting={waiting}
      onOpenSources={(targetMachine) =>
        void navigate(settingsRequestPath("plugins", { machine: targetMachine }))
      }
      // A handoff to the AI chat leaves Settings for the page it was opened from.
      onCloseDialog={() => {
        void navigate(settingsReturnPath());
        return true;
      }}
    />
  );
}

/** The pages of the sandbox backends, once they are known. */
export const sandboxBackends = (pages: readonly Page[] | null): Page[] =>
  (pages ?? []).filter((p) => isSandboxBackend(p.package));

/** A row for each backend, opening its page under the sandbox's. */
export function SandboxBackends({ pages }: { pages: readonly Page[] }) {
  if (pages.length === 0) return null;
  return (
    <SettingsCard title={S.settingsPage.sandboxBackends}>
      {pages.map((page) => (
        <SettingsLinkRow
          key={page.key}
          label={page.title}
          description={pluginLine(page)}
          media={<PluginPageIcon page={page} size="fill" />}
          value={pluginVersionLabel(page)}
          to={settingsPath({ category: "sandbox", sub: [page.package] })}
        />
      ))}
    </SettingsCard>
  );
}
