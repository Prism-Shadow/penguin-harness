/** A plugin's demo as a new chat's draft: written, never sent, on an Agent that has the plugin. */
import { useState } from "react";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "@prismshadow/penguin-kit";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import type { PluginItem, QuickStartItem } from "@prismshadow/penguin-library-plugin/types";
import {
  S,
  agentDisplayName,
  localizedText,
  useAuth,
  useLocale,
  useProject,
} from "@prismshadow/penguin-web/internal";
import {
  DRAFT_SESSION_ID,
  draftKey,
  loadDraft,
  prepareNewChatDraft,
  saveDraft,
} from "@prismshadow/penguin-web/internal-hub";
import type { InstallTarget } from "./install-target";
import { StdioInstallBody } from "./plugin-mcp";
import {
  installNeedsConfirm,
  libraryQuickStart,
  pluginComplete,
  type InstalledMap,
} from "./plugin-status";

export function useQuickStart({
  projectId,
  targets,
  installed,
  install,
  isCurrentVisit,
}: {
  projectId: string | null;
  targets: readonly InstallTarget[];
  installed: InstalledMap;
  install: (key: string, plugin: PluginItem) => Promise<boolean>;
  isCurrentVisit: () => boolean;
}) {
  const navigate = useNavigate();
  const { locale } = useLocale();
  const userId = useAuth().user?.userId ?? null;
  const { setCurrentAgentId } = useProject();
  /** A plugin its Agent lacks: installing it comes first, and is asked. */
  const [pending, setPending] = useState<{
    plugin: PluginItem;
    key: string;
    projectId: string | null;
  } | null>(null);
  const [installing, setInstalling] = useState(false);

  /** Without a demo it is the plain new chat with that Agent, its text left as it was. */
  const open = (demo: QuickStartItem | null, plugin: PluginItem, target: InstallTarget) => {
    const agentId = target.agent.agentId;
    const place = target.machine ? { machineId: target.machine.machineId, workspace: "" } : {};
    if (userId && projectId) {
      // Text typed and not sent is parked as a draft conversation of its own first.
      prepareNewChatDraft(userId, projectId);
      const key = draftKey(userId, projectId);
      const { skills: _skills, goal: _goal, promptHooks: _promptHooks, ...rest } = loadDraft(key);
      saveDraft(key, {
        ...rest,
        ...place,
        agentId,
        ...(demo !== null ? { text: localizedText(locale, demo.prompt, demo.promptZh) } : {}),
        ...(demo?.skills?.length ? { skills: demo.skills } : {}),
        ...(demo?.goal === true ? { goal: true as const } : {}),
        ...(plugin.composerMode === true && demo?.goal !== true
          ? { promptHooks: [plugin.name] }
          : {}),
        // A target left over would forward the demo to another Agent.
        handoffAgentId: undefined,
      });
    }
    if (!target.machine) setCurrentAgentId(agentId);
    void navigate(`/chat/${DRAFT_SESSION_ID}`, { state: { agentId, ...place } });
  };

  const start = (plugin: PluginItem, target: InstallTarget | undefined) => {
    const demo = libraryQuickStart(plugin);
    if (demo === null || !target || target.machine?.live === false) return;
    if (pluginComplete(plugin, installed.get(target.key))) open(demo, plugin, target);
    else setPending({ plugin, key: target.key, projectId });
  };

  const target =
    pending?.projectId === projectId ? targets.find((t) => t.key === pending?.key) : undefined;
  const confirm = async (plugin: PluginItem, on: InstallTarget) => {
    setInstalling(true);
    const ok = await install(on.key, plugin);
    setInstalling(false);
    setPending(null);
    if (ok && isCurrentVisit()) open(libraryQuickStart(plugin), plugin, on);
  };

  const dialog = (
    <DialogPresence
      when={
        pending !== null && target !== undefined && target.machine?.live !== false
          ? { plugin: pending.plugin, target }
          : null
      }
    >
      {({ plugin, target }, presence) => (
        <ConfirmDialog
          {...presence}
          title={S.plugins.quickStartInstallTitle(
            plugin.name,
            [agentDisplayName(target.agent), target.machine?.label].filter(Boolean).join(" · "),
          )}
          confirmLabel={S.plugins.install}
          busy={installing}
          onClose={() => setPending(null)}
          onConfirm={() => void confirm(plugin, target)}
        >
          <div className="space-y-3 text-foreground">
            <p>{S.plugins.quickStartAfterInstall}</p>
            {/* A stdio server: the command it runs here is said before it does. */}
            {installNeedsConfirm(plugin, installed.get(target.key)) && (
              <StdioInstallBody plugin={plugin} />
            )}
          </div>
        </ConfirmDialog>
      )}
    </DialogPresence>
  );

  return { open, start, dialog };
}
