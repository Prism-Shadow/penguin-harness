/** Vertical tab and workspace sidebar for the opt-in Browser-First view. */
import { useState, type FormEvent } from "react";
import {
  AgentAvatar,
  Button,
  Dropdown,
  GlyphIcon,
  ICON_GAP,
  ICON_SIZE,
  ICONS,
  IconButton,
  ImageIcon,
  Input,
  Menu,
  MenuItem,
  SidebarAccountButton,
  Text,
  UserAvatar,
} from "@prismshadow/penguin-ui";
import { useAgentAvatarSrc } from "../../lib/agent-avatar";
import { NEW_CHAT_ICON } from "../../lib/nav-icons";
import { useShortcutTitle } from "../../lib/shortcuts/use-keymap";
import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";
import { ProjectSwitcher } from "@prismshadow/penguin-library-project/web/projects/project-switcher";
import { agentDisplayName } from "../../state/project";
import { UserMenu } from "../sidebar/user-menu";
import { useBrowserFirst, type BrowserFirstTab } from "./context";

const ROW = "rounded-md px-2 text-left transition-colors duration-150";
const tone = (active: boolean) =>
  active ? "bg-control-selected font-medium text-fg" : "text-fg-muted hover:bg-fg/7 hover:text-fg";

function TabWorkspaceMenu({ tab }: { tab: BrowserFirstTab }) {
  const bf = useBrowserFirst();
  const [open, setOpen] = useState(false);
  const localWorkspaces = bf.workspaces.filter((ws) => ws.source === "local");
  if (localWorkspaces.length === 0) return null;
  return (
    <Dropdown
      open={open}
      setOpen={setOpen}
      portal={{ direction: "down", align: "right" }}
      menuClass="w-48"
      button={
        <IconButton
          size="sm"
          variant="ghost"
          label={`Workspaces for ${tab.title}`}
          title={`Workspaces for ${tab.title}`}
          onClick={() => setOpen((v) => !v)}
          className="opacity-0 group-hover:opacity-100 focus:opacity-100"
        >
          <GlyphIcon d={ICONS.folder} size={ICON_SIZE.inlineGlyph} />
        </IconButton>
      }
    >
      <Menu label={`Workspaces for ${tab.title}`}>
        {localWorkspaces.map((ws) => (
          <MenuItem
            key={ws.id}
            label={ws.name}
            checked={ws.pageKeys.includes(tab.key)}
            onSelect={() => bf.toggleTabInWorkspace(ws.id, tab.key)}
          />
        ))}
      </Menu>
    </Dropdown>
  );
}

export function BrowserFirstSidebar({
  onCollapse,
  onNavigate,
}: {
  onCollapse?: () => void;
  onNavigate?: () => void;
}) {
  const bf = useBrowserFirst();
  const { user } = useAuth();
  const avatarSrc = useAgentAvatarSrc();
  const collapseTooltip = useShortcutTitle(S.nav.collapseSidebar, "sidebar.toggle");
  const newChatTooltip = useShortcutTitle(S.chat.newSessionMenu, "chat.new");

  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [workspaceDraft, setWorkspaceDraft] = useState("");

  const activeWorkspaceId = bf.activeWorkspace?.id ?? null;
  const runningCount = bf.allTabs.filter((tab) => tab.running).length;
  const goAndClose = (action: () => void) => {
    action();
    onNavigate?.();
  };

  const submitWorkspace = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = workspaceDraft.trim();
    if (trimmed === "") return;
    bf.createWorkspace(trimmed);
    setWorkspaceDraft("");
    setCreatingWorkspace(false);
  };

  const workspacePills: Array<{ id: string | null; name: string }> = [
    { id: null, name: S.appCenter.allApps },
    ...bf.workspaces.map(({ id, name }) => ({ id, name })),
  ];

  return (
    <div data-browser-first-sidebar="" className="flex h-full w-full flex-col overflow-hidden">
      {/* Header: fold, Project switcher, exit */}
      <div className="flex shrink-0 items-center gap-1 px-2 pt-2">
        {onCollapse !== undefined && (
          <IconButton
            size="sm"
            variant="ghost"
            label={S.nav.collapseSidebar}
            title={collapseTooltip}
            onClick={onCollapse}
          >
            <GlyphIcon d={ICONS.panelLeft} size={ICON_SIZE.iconButton} />
          </IconButton>
        )}

        <ProjectSwitcher />

        <IconButton
          size="sm"
          variant="ghost"
          label="Return to standard view"
          title="Return to standard view"
          onClick={bf.exitBrowserFirst}
        >
          <GlyphIcon d={ICONS.appLayout} size={ICON_SIZE.iconButton} />
        </IconButton>
      </div>

      {/* Logical workspace strip */}
      <div className="shrink-0 border-b border-line px-2 py-2">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Workspaces">
          {workspacePills.map((ws) => {
            const active = activeWorkspaceId === ws.id;
            return (
              <button
                key={ws.id ?? "__all__"}
                type="button"
                aria-pressed={active}
                onClick={() => bf.selectWorkspace(ws.id)}
                className={`max-w-36 truncate py-1 text-xs ${ROW} ${tone(active)}`}
              >
                {ws.name}
              </button>
            );
          })}
          <IconButton
            size="sm"
            variant="ghost"
            label={S.chat.newWorkspaceEntity}
            title={S.chat.newWorkspaceEntity}
            onClick={() => setCreatingWorkspace((v) => !v)}
          >
            <GlyphIcon d={ICONS.plus} size={ICON_SIZE.inlineGlyph} />
          </IconButton>
          {bf.activeWorkspace?.source === "local" && (
            <IconButton
              size="sm"
              variant="ghost"
              label={`Delete workspace ${bf.activeWorkspace.name}`}
              title={`Delete workspace ${bf.activeWorkspace.name}`}
              onClick={() => bf.deleteWorkspace(bf.activeWorkspace!.id)}
            >
              <GlyphIcon d={ICONS.trash} size={ICON_SIZE.inlineGlyph} />
            </IconButton>
          )}
        </div>

        {creatingWorkspace && (
          <form onSubmit={submitWorkspace} className="mt-2 space-y-1.5">
            <Input
              aria-label="Workspace name"
              placeholder="Workspace name"
              value={workspaceDraft}
              onChange={(e) => setWorkspaceDraft(e.target.value)}
            />
            <div className="flex justify-end gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCreatingWorkspace(false);
                  setWorkspaceDraft("");
                }}
              >
                {S.common.cancel}
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={workspaceDraft.trim() === ""}
              >
                {S.common.create}
              </Button>
            </div>
          </form>
        )}
      </div>

      {/* Vertical workbench tabs */}
      <nav
        aria-label={S.workbenches.title}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-clip px-2 py-2"
      >
        <div className="flex items-center justify-between px-1 pb-1">
          <div className={`flex items-center ${ICON_GAP.row}`}>
            <Text variant="eyebrow">{S.workbenches.title}</Text>
            <span className="text-xs tabular-nums text-fg-subtle">{runningCount}</span>
          </div>
          <div className="flex items-center gap-1">
            <IconButton
              size="sm"
              variant="ghost"
              label={S.workbenches.importTitle}
              title={S.workbenches.importTitle}
              disabled={!bf.openImport}
              onClick={() => bf.openImport?.()}
            >
              <GlyphIcon d={ICONS.upload} size={ICON_SIZE.inlineGlyph} />
            </IconButton>
            <IconButton
              size="sm"
              variant="ghost"
              label={S.appCenter.title}
              title={S.appCenter.title}
              onClick={() => goAndClose(bf.openAppCenter)}
            >
              <GlyphIcon d={ICONS.tiles} size={ICON_SIZE.inlineGlyph} />
            </IconButton>
          </div>
        </div>

        {bf.loading ? (
          <p className="px-2 py-2 text-xs text-fg-muted">{S.common.loading}</p>
        ) : bf.loadError ? (
          <div className="space-y-1 px-2 py-2">
            <p className="text-xs text-fg-muted">{S.common.unknownError}</p>
            <Button size="sm" variant="ghost" onClick={bf.reloadCatalog}>
              {S.common.retry}
            </Button>
          </div>
        ) : bf.visibleTabs.length === 0 ? (
          <div className="space-y-1 px-2 py-2">
            <p className="text-xs text-fg-muted">
              {bf.activeWorkspace !== null
                ? "No workbench pages in this workspace yet."
                : S.appCenter.emptyTitle}
            </p>
            {bf.activeWorkspace !== null ? (
              <Button size="sm" variant="ghost" onClick={() => bf.selectWorkspace(null)}>
                {S.appCenter.allApps}
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => goAndClose(bf.openAppCenter)}>
                {S.appCenter.title}
              </Button>
            )}
          </div>
        ) : (
          <ul className="space-y-px">
            {bf.visibleTabs.map((tab) => {
              const { build, icon, agentName } = tab.shortcut;
              return (
                <li
                  key={tab.key}
                  data-browser-first-tab={tab.key}
                  className="group flex items-center gap-1"
                >
                  <button
                    type="button"
                    disabled={build === "building"}
                    aria-current={tab.active ? "page" : undefined}
                    onClick={() => goAndClose(() => bf.openTab(tab))}
                    className={`flex min-w-0 flex-1 items-center ${ICON_GAP.menu} ${ROW} py-1.5 disabled:cursor-not-allowed disabled:opacity-50 ${
                      tab.active
                        ? "bg-control-selected text-fg"
                        : "text-fg-muted hover:bg-fg/7 hover:text-fg"
                    }`}
                  >
                    <ImageIcon
                      icon={icon ?? null}
                      size={ICON_SIZE.navRow}
                      fallback={
                        <GlyphIcon
                          d={ICONS.appWindow}
                          size={ICON_SIZE.navRow}
                          className="shrink-0 text-fg-subtle"
                        />
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{tab.title}</span>
                      {bf.conversationAgents.length > 1 && (
                        <span className="block truncate text-xs text-fg-subtle">{agentName}</span>
                      )}
                    </span>
                    {build === "building" ? (
                      <span className="shrink-0 text-xs text-fg-subtle">
                        {S.appCenter.building}
                      </span>
                    ) : build === "failed" ? (
                      <span className="shrink-0 text-xs text-tone-danger-fg">
                        {S.appCenter.broken}
                      </span>
                    ) : tab.running ? (
                      <span
                        aria-label={S.appCenter.running}
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                      />
                    ) : null}
                  </button>
                  <TabWorkspaceMenu tab={tab} />
                  {tab.running && (
                    <IconButton
                      size="sm"
                      variant="ghost"
                      label={`${S.common.close} ${tab.title}`}
                      title={S.common.close}
                      onClick={() => bf.closeTab(tab)}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                    >
                      <GlyphIcon d={ICONS.cross} size={ICON_SIZE.inlineGlyph} />
                    </IconButton>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Host Agent selector + New chat */}
      <div className="shrink-0 border-t border-line px-2 py-2">
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            {bf.superAgent !== null ? (
              <Dropdown
                open={agentMenuOpen}
                setOpen={setAgentMenuOpen}
                portal={{ direction: "up", align: "left" }}
                menuClass="w-56"
                button={
                  <button
                    type="button"
                    data-browser-first-super-agent={bf.superAgent.agentId}
                    aria-haspopup="menu"
                    aria-expanded={agentMenuOpen}
                    onClick={() => setAgentMenuOpen((v) => !v)}
                    className={`flex w-full items-center ${ICON_GAP.menu} ${ROW} py-1.5 hover:bg-fg/7`}
                  >
                    <AgentAvatar
                      id={bf.superAgent.agentId}
                      src={avatarSrc(bf.superAgent.agentId)}
                      size={ICON_SIZE.groupHeaderAvatar}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-fg">
                        {agentDisplayName(bf.superAgent)}
                      </span>
                      <span className="block truncate text-xs text-fg-subtle">Host Agent</span>
                    </span>
                    <GlyphIcon
                      d={ICONS.chevronDown}
                      size={ICON_SIZE.caret}
                      className="shrink-0 text-fg-subtle"
                    />
                  </button>
                }
              >
                <Menu label="Host Agent">
                  {bf.conversationAgents.map((agent) => (
                    <MenuItem
                      key={agent.agentId}
                      label={agentDisplayName(agent)}
                      checked={agent.agentId === bf.superAgent?.agentId}
                      onSelect={() => {
                        setAgentMenuOpen(false);
                        bf.selectSuperAgent(agent.agentId);
                      }}
                    />
                  ))}
                </Menu>
              </Dropdown>
            ) : (
              <p className="px-2 py-1 text-xs text-fg-muted">{S.nav.agents}</p>
            )}
          </div>
          <IconButton
            size="sm"
            variant="ghost"
            label={S.chat.newSessionMenu}
            title={newChatTooltip}
            onClick={() => goAndClose(bf.startNewConversation)}
          >
            <GlyphIcon d={NEW_CHAT_ICON} size={ICON_SIZE.inlineGlyph} />
          </IconButton>
        </div>
      </div>

      {/* Shared account footer */}
      <div className="shrink-0 border-t border-line px-2 py-2">
        <UserMenu
          portal={{ direction: "up", align: "left" }}
          menuClass="w-60"
          trigger={({ open, toggle }) => (
            <SidebarAccountButton
              avatar={
                <UserAvatar {...(user?.avatar !== undefined ? { avatar: user.avatar } : {})} />
              }
              name={user?.displayName ?? user?.userId ?? S.nav.userSettings}
              expanded={open}
              onClick={toggle}
            />
          )}
        />
      </div>
    </div>
  );
}
