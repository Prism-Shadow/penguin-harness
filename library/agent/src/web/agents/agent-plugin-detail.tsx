/**
 * A plugin's detail on the Agent settings Plugins sub-page: the Plugins page's product page
 * (`PluginDetailModal`) with this Agent's status on its facts line, the market's cover and
 * screenshots for the plugin's package (this server's curation, as the market reads it), the
 * README and the files read from the server the Agent lives on, no "used by" count, and one
 * section of its own after the About — **On this agent**, what of the plugin the Agent carries:
 *
 * - one group per kind it has a part (or a missing part) of — Skills, the hook package, MCP
 *   servers, workbenches — each headed by its kind and, at the head's end, the way to where that
 *   kind is managed (its sub-page; the Tools tab for MCP servers), which closes the dialog;
 * - one line per part: its name and the version installed (a hook package's hook points, an MCP
 *   server's target and what it waits for, with the owner's Set up while it misses vault keys);
 * - a part the library ships and the Agent lacks, muted, marked "Missing";
 * - for a plugin that also ships server modules, one line for the module: how it stands on the
 *   Agent's server — running, off, awaiting the administrator, stopped, failed, waiting for a
 *   restart — and the row's action for it (Enable server module, or Ask the administrator).
 *
 * Its footer holds the row's actions, each with its word. A plugin gone from the library has no
 * README or files to show: its detail is its status, what the Agent carries of it, and the owner's
 * Uninstall.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemMedia,
  ItemTitle,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  cn,
} from "@prismshadow/penguin-kit";
import { BookOpenIcon, FishingHookIcon, PlugIcon, ServerIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import { useRead, S, localizedText, workbenchTabsOf } from "@prismshadow/penguin-web/internal";
import {
  MARKET_KEY,
  McpServerMarks,
  McpSetUpModal,
  rowVersion,
  ModuleStatusMark,
  PluginDetailModal,
  TileIcon,
  type TileIconSource,
  artOf,
  hasParts,
  pluginMarket,
  AgentPluginGroup,
  AgentTarget,
  PluginRow,
} from "@prismshadow/penguin-web/internal-hub";
import type { AgentPluginActions } from "./agent-plugin-actions";
import {
  AgentStatusMark,
  agentStatusHint,
  ModuleActionButton,
  agentPluginActions,
  type AgentModule,
} from "./agent-plugin-row";
import { agentCopyVersion } from "./agent-plugin-version";
import type { PluginsSubPage } from "./plugins-subpages";
import type { IconComponent } from "./kit-parts";
import { PartGroup, RowTag } from "./part-row";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** Where each kind of part is managed. */
const MANAGED_ON = {
  skills: "skills",
  hooks: "hooks",
  mcpServers: "tools",
  workbenches: "workbenches",
} as const satisfies Record<string, PluginsSubPage | "tools">;

/**
 * One part on a line, an `Item` of its kind's group: its kind's icon (an app its own), its name,
 * what is known of it under the name (a version, hook points, a target), and its own controls at
 * the end.
 */
function FactRow({
  icon: Icon,
  app,
  name,
  mono = false,
  muted = false,
  trailing,
  children,
}: {
  icon?: IconComponent;
  /** The app this row stands for, in place of `icon`. */
  app?: TileIconSource;
  name: ReactNode;
  mono?: boolean;
  muted?: boolean;
  trailing?: ReactNode;
  children?: ReactNode;
}) {
  const has = (node: ReactNode) => node !== undefined && node !== null && node !== false;
  return (
    <Item size="xs">
      {Icon !== undefined && (
        <ItemMedia variant="icon">
          <Icon aria-hidden />
        </ItemMedia>
      )}
      {app !== undefined && (
        // A size larger than the line icons, in the middle of their column.
        <ItemMedia className="-mx-px">
          <TileIcon shortcut={app} size={20} />
        </ItemMedia>
      )}
      <ItemContent>
        <ItemTitle className={cn(mono && "font-mono", muted && "text-muted-foreground")}>
          {name}
        </ItemTitle>
        {has(children) && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {children}
          </div>
        )}
      </ItemContent>
      {has(trailing) && <ItemActions>{trailing}</ItemActions>}
    </Item>
  );
}

/** The row that names a part the library ships and the Agent lacks. */
function MissingRow({
  name,
  ...mark
}: {
  icon?: IconComponent;
  app?: TileIconSource;
  name: string;
}) {
  return (
    <FactRow
      {...mark}
      name={name}
      mono
      muted
      trailing={
        <RowTag variant="warning" hint={S.agentPlugins.missingPartHint}>
          {S.agentPlugins.missingPart}
        </RowTag>
      }
    />
  );
}

/** One kind's section: its title with the way to where it is managed, then its rows. */
function PartKind({
  kind,
  onManage,
  children,
}: {
  kind: keyof typeof MANAGED_ON;
  onManage: ((to: PluginsSubPage | "tools") => void) | undefined;
  children: ReactNode;
}) {
  const label = S.agentPlugins.partKinds[kind];
  return (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h4 />} className="text-sm">
          {label}
        </SectionTitle>
        {onManage && (
          <SectionAction>
            <Button size="xs" variant="ghost" onClick={() => onManage(MANAGED_ON[kind])}>
              {S.agentPlugins.managePart[kind]}
            </Button>
          </SectionAction>
        )}
      </SectionHeader>
      <SectionContent>
        <PartGroup label={label}>{children}</PartGroup>
      </SectionContent>
    </Section>
  );
}

/** "On this agent": what of the plugin the Agent carries, and lacks, by kind. */
export function AgentPartsSection({
  entry,
  title,
  target,
  agentName,
  isOwner,
  locale,
  module,
  actions,
  onManage,
  onReload,
  libraryVersion,
}: {
  entry: AgentPluginGroup;
  /** The library's version of the plugin; undefined once it left the library. */
  libraryVersion: string | undefined;
  title: string;
  target: AgentTarget;
  agentName: string;
  isOwner: boolean;
  locale: "zh" | "en";
  /** The plugin's server module on the Agent's server, when it ships one. */
  module: AgentModule | undefined;
  actions: AgentPluginActions | undefined;
  onManage: ((to: PluginsSubPage | "tools") => void) | undefined;
  /** Reads the lists again: a server's vault keys were set. */
  onReload: () => void;
}) {
  const [settingUp, setSettingUp] = useState(false);
  const { skills, hooks, mcpServers, workbenches } = entry.parts;
  const { missing, plugin } = entry;
  const keysMissing = mcpServers.some((server) => server.missingKeys.length > 0);
  const version = agentCopyVersion(entry, libraryVersion);
  return (
    <Section className="mt-5">
      <SectionHeader>
        <SectionTitle render={<h3 />}>{S.agentPlugins.onAgentTitle}</SectionTitle>
        {version !== undefined && (
          <SectionAction className="font-mono text-xs text-muted-foreground">
            {`v${version}`}
          </SectionAction>
        )}
      </SectionHeader>
      <SectionContent className="flex flex-col gap-4">
        {(skills.length > 0 || missing.skills.length > 0) && (
          <PartKind kind="skills" onManage={onManage}>
            {skills.map((skill) => (
              <FactRow key={skill.name} icon={BookOpenIcon} name={skill.name} mono>
                {skill.version && (
                  <span className="min-w-0 truncate font-mono">{skill.version}</span>
                )}
              </FactRow>
            ))}
            {missing.skills.map((name) => (
              <MissingRow key={name} icon={BookOpenIcon} name={name} />
            ))}
          </PartKind>
        )}
        {(hooks.length > 0 || missing.hooks) && (
          <PartKind kind="hooks" onManage={onManage}>
            {hooks.map((hook) => (
              <FactRow key={hook.name} icon={FishingHookIcon} name={hook.name} mono>
                {hook.events.map((event) => (
                  <Badge key={event} variant="secondary">
                    {event}
                  </Badge>
                ))}
                {hook.version && <span className="min-w-0 truncate font-mono">{hook.version}</span>}
              </FactRow>
            ))}
            {missing.hooks && <MissingRow icon={FishingHookIcon} name={entry.name} />}
          </PartKind>
        )}
        {(mcpServers.length > 0 || missing.mcpServers.length > 0) && (
          <PartKind kind="mcpServers" onManage={onManage}>
            {mcpServers.map((server) => (
              <FactRow
                key={server.name}
                icon={PlugIcon}
                name={server.name}
                mono
                trailing={
                  <>
                    <McpServerMarks
                      keys={server.missingKeys}
                      where={isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}
                      signIn={server.signIn}
                    />
                    {isOwner && server.missingKeys.length > 0 && plugin !== null && (
                      <Button
                        size="xs"
                        variant="ghost"
                        aria-label={`${S.plugins.setUp} ${server.name}`}
                        onClick={() => setSettingUp(true)}
                      >
                        {S.plugins.setUp}
                      </Button>
                    )}
                  </>
                }
              >
                <span className="min-w-0 truncate font-mono">{server.target}</span>
              </FactRow>
            ))}
            {missing.mcpServers.map((name) => (
              <MissingRow key={name} icon={PlugIcon} name={name} />
            ))}
          </PartKind>
        )}
        {(workbenches.length > 0 || missing.workbenches.length > 0) && (
          <PartKind kind="workbenches" onManage={onManage}>
            {workbenches.map((workbench) => {
              const first = workbenchTabsOf([workbench])[0];
              return (
                <FactRow
                  key={workbench.id}
                  app={{ ...workbench, workbenchId: workbench.id, plugin: entry.name }}
                  name={first ? localizedText(locale, first.title, first.titleZh) : workbench.name}
                >
                  {workbench.version && (
                    <span className="min-w-0 truncate font-mono">v{workbench.version}</span>
                  )}
                </FactRow>
              );
            })}
            {missing.workbenches.map((name) => (
              <MissingRow key={name} app={{ workbenchId: name, plugin: entry.name }} name={name} />
            ))}
          </PartKind>
        )}
        {module !== undefined && (
          <PartGroup label={S.agentPlugins.module.title}>
            <FactRow
              icon={ServerIcon}
              name={S.agentPlugins.module.title}
              trailing={
                actions && (
                  <ModuleActionButton
                    entry={entry}
                    title={title}
                    module={module}
                    actions={actions}
                    variant="ghost"
                  />
                )
              }
            >
              <ModuleStatusMark mark={module.mark} onMachine={module.onMachine} words="fact" />
            </FactRow>
          </PartGroup>
        )}
      </SectionContent>
      <DialogPresence when={settingUp && keysMissing && plugin !== null ? plugin : null}>
        {(plugin, presence) => (
          <McpSetUpModal
            {...presence}
            projectId={target.projectId}
            agentId={target.agentId}
            machineId={target.machineId}
            agentName={agentName}
            title={title}
            plugin={plugin}
            onClose={() => setSettingUp(false)}
            onSaved={onReload}
          />
        )}
      </DialogPresence>
    </Section>
  );
}

export function AgentPluginDetail({
  entry,
  row,
  title,
  categoryTitle,
  target,
  agentName,
  isOwner,
  locale,
  actions,
  module,
  onClose,
  onManage,
  onReload,
}: {
  entry: AgentPluginGroup;
  /** The library's row of the plugin; undefined once it left the library. */
  row: PluginRow | undefined;
  title: string;
  categoryTitle: string;
  target: AgentTarget;
  agentName: string;
  isOwner: boolean;
  locale: "zh" | "en";
  actions: AgentPluginActions | undefined;
  /** The plugin's server module on the Agent's server, for a plugin the Agent carries that ships one. */
  module?: AgentModule | undefined;
  onClose: () => void;
  onManage: ((to: PluginsSubPage | "tools") => void) | undefined;
  onReload: () => void;
}) {
  const footer = actions ? agentPluginActions(entry, title, isOwner, actions) : [];
  // The market's curation, as the Plugins page last read it: the same cover here as there. A
  // plugin without a picture (or a server without a curation, 404) shows no cover at all.
  const market = useRead(pluginMarket, MARKET_KEY, () => api.getPluginMarket()).value;
  const { missing } = entry;
  const carried =
    hasParts(entry.parts) ||
    missing.hooks ||
    missing.skills.length + missing.mcpServers.length + missing.workbenches.length > 0;
  const parts = carried ? (
    <AgentPartsSection
      entry={entry}
      libraryVersion={row === undefined ? undefined : rowVersion(row)}
      title={title}
      target={target}
      agentName={agentName}
      isOwner={isOwner}
      locale={locale}
      module={module}
      actions={actions}
      onManage={onManage}
      onReload={onReload}
    />
  ) : undefined;
  if (row === undefined) {
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <Alert>
            <AlertTitle>
              <AgentStatusMark entry={entry} />
            </AlertTitle>
            <AlertDescription>{agentStatusHint(entry)}</AlertDescription>
          </Alert>
          {parts}
          {footer.length > 0 && <DialogFooter>{footer}</DialogFooter>}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <PluginDetailModal
      row={row}
      machineId={target.machineId}
      head={{ status: <AgentStatusMark entry={entry} />, categoryTitle, usedBy: null }}
      art={artOf(market, row)}
      afterAbout={parts}
      footer={footer.length > 0 ? <>{footer}</> : null}
      onClose={onClose}
    />
  );
}
