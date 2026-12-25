/**
 * The pages of plugins' options. The App Center opens a plugin's (`/settings/plugins/<package>`);
 * a sandbox backend's (bwrap, seatbelt, wsl, dsh: the sandbox-* plugins) is a sub-page of Agent
 * permissions (`/settings/access/<package>`), and one asked for under the plugins (an old
 * `plugin:<package>` key, the sandbox's own check rows) is sent there. A page a module contributed
 * with no category and no plugin opens the same way by its key, from a row on General & updates.
 *
 * The plugin pages are known once this server's plugin library (and, for an admin, its plugin
 * settings) have answered; until then a page that may be one waits rather than falling back.
 */
import { useCallback, useEffect, useMemo, useState, type ComponentProps } from "react";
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
import { useContributionsSettled } from "./contributions-settled";
import { entryPlugin, isSandboxBackend, pluginPages, type PluginPage } from "./lib/plugin-pages";
import { usePluginPagesIndex, type MarketHoldings } from "./plugin-pages-index";
import { PluginPageBody, PluginPageIcon, pluginVersionLabel } from "./plugin-page";
import { PluginsSection } from "./plugins-section";
import { useSectionProps } from "./section-props";
import { LIT_ROWS, SettingsCard, SettingsLinkRow, pageIcon } from "./settings-kit";
import { contributedVisible, useSettingsModel, type SettingsModel } from "./settings-model";
import { SubPageHero } from "./settings-heroes";
import { settingsReturnPath } from "./settings-runtime";

export type { MarketHoldings };

type Page = PluginPage<SettingsSectionCode>;

/**
 * This viewer's plugin pages, null until the library (and an admin's plugin settings) answered; why
 * those settings could not be read (`failed`), and a way to ask for them again. `machine`: one an
 * address names, which is asked without waiting for the list of connected machines.
 */
export function usePluginPages(
  model: SettingsModel,
  market?: MarketHoldings,
  machine?: string | null,
): {
  pages: Page[] | null;
  /** Whether a machine may still bring a page: it has not answered yet. */
  waiting: boolean;
  failed?: string | undefined;
  retry?: (() => Promise<void>) | undefined;
  /** The plugins each connected machine has settings of, as it has answered (an administrator's). */
  machines: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const locale = webLocale();
  const isAdmin = model.viewer.isAdmin;
  const connected = useSessionsIfAny()?.machineIds ?? [];
  const machineIds =
    machine == null || connected.includes(machine) ? connected : [...connected, machine];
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
  const waiting = index === null || index.waiting;
  return { pages, waiting, failed: index?.failed, retry: index?.retry, machines };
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
        { category: isSandboxBackend(pkg) ? "access" : "plugins", sub: [pkg] },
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

/** Whether `key` is a contributed page of its own, which waits for no machine. */
const contributes = (model: SettingsModel, key: string): boolean =>
  model.contributed.some((s) => s.data.key === key);

/** While the plugin pages are not known yet. */
function Waiting() {
  return <Skeleton className="h-40 w-full rounded-xl" />;
}

/** How long a machine may take to be connected, and with it a plugin that only it has. */
const CONNECT_MS = 2000;

/**
 * A plugin nobody has named yet. For an administrator a machine may still bring it: one that has
 * not answered (`waiting`), or one whose connection is not known yet, as after a reload. Then the
 * address is given up for `to`.
 */
function Unknown({ waiting, model, to }: { waiting: boolean; model: SettingsModel; to: string }) {
  const settled = useContributionsSettled();
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), CONNECT_MS);
    return () => clearTimeout(timer);
  }, []);
  if (waiting || !settled || (model.viewer.isAdmin && !late)) return <Waiting />;
  return <Navigate replace to={to} />;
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

/** A contributed page of its own (no category, no plugin). */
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

/** The options of the plugin `name`, or the contributed page of that key. */
export function PluginOptionsPage({
  name,
  machine,
  model,
}: {
  name: string;
  machine: string | null;
  model: SettingsModel;
}) {
  const { pages, waiting } = usePluginPages(model, undefined, machine);
  const page = pages?.find((p) => p.package === name);
  if (page === undefined) {
    if (contributes(model, name)) return <StandalonePage sectionKey={name} model={model} />;
    return <Unknown waiting={waiting} model={model} to={settingsPath({ category: "plugins" })} />;
  }
  if (isSandboxBackend(name)) {
    return <Navigate replace to={settingsPath({ category: "access", sub: [name] })} />;
  }
  return <PluginSubPage page={page} machine={machine} model={model} />;
}

/** A row for each contributed page of its own; nothing without one. */
export function StandaloneCard({ model }: { model: SettingsModel }) {
  const standalone = model.contributed.filter(
    (s) =>
      s.data.group !== "plugin" &&
      s.data.category === undefined &&
      contributedVisible(s, model.viewer),
  );
  if (standalone.length === 0) return null;
  return (
    <SettingsCard title={S.settings.groupPlugins}>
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
  );
}

/** A sandbox backend's options, a sub-page of Agent access. */
export function SandboxBackendPage({
  name,
  machine,
  model,
}: {
  name: string;
  machine: string | null;
  model: SettingsModel;
}) {
  const { pages, waiting } = usePluginPages(model, undefined, machine);
  const page = pages?.find((p) => p.package === name);
  if (page === undefined) {
    return <Unknown waiting={waiting} model={model} to={settingsPath({ category: "access" })} />;
  }
  return <PluginSubPage page={page} machine={machine} model={model} />;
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
          to={settingsPath({ category: "access", sub: [page.package] })}
        />
      ))}
    </SettingsCard>
  );
}
