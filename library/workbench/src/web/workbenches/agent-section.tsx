import { useEffect, useState, type ReactNode } from "react";
import { SettingsList, ToggleRow, toastSuccess, ICONS } from "@prismshadow/penguin-ui";
import {
  S,
  localizedText,
  useInstantSetting,
  useProjectIfAny,
  toldFailure,
  toastFailure,
} from "@prismshadow/penguin-web/internal";
import type { WorkbenchesResponse } from "@prismshadow/penguin-server/api";
import {
  PluginSectionContext,
  type AgentPluginSection,
  type SectionData,
  type SectionProps,
  type PartRef,
} from "@prismshadow/penguin-library-agent/web/agents/plugins-subpages";
import { PartFilesDialog } from "@prismshadow/penguin-library-agent/web/agents/part-files-dialog";
import { WorkbenchImportDialog, useWorkbenchRows } from "./agent-workbenches";
import { getWorkbenches, setWorkbenchesEnabled } from "../api";
import { SystemAgentApps } from "./system-agent-apps";
import { workbenchLoadFailure } from "./workbench-load-failure";
import { workbenchTabsOf, onWorkbenchUpdate } from "./workbench-tabs";

const section: AgentPluginSection = {
  key: "workbenches",
  Page: ({ system, ...props }) =>
    system ? props.active ? <SystemAgentApps /> : null : <AgentWorkbenches {...props} />,
  subscribe: onWorkbenchUpdate,
  async load(projectId, agentId, machineId) {
    return inventory(await getWorkbenches(projectId, agentId, machineId));
  },
  get importTitle() {
    return S.workbenches.importTitle;
  },
  get systemDescription() {
    return S.agent.systemAppsDesc;
  },
  glyph: ICONS.anvil,
  count: (agent) => agent.workbenchCount ?? 0,
  countLabel: (n) => S.workbenches.count(n),
  partLabel: (id) => S.agentPlugins.partWorkbench(id),
  title(item, locale) {
    const first = workbenchTabsOf([item])[0];
    return first ? localizedText(locale, first.title, first.titleZh) : item.name;
  },
};

export function AgentWorkbenchProvider({ children }: { children: ReactNode }) {
  const project = useProjectIfAny();
  const currentId = project?.currentProject?.projectId;
  const reloadAgents = project?.reloadAgents;
  useEffect(() => {
    if (!reloadAgents || !currentId) return;
    // A burst of changes needs at most one follow-up read.
    let reading = false;
    let owed = false;
    const reread = async () => {
      if (reading) {
        owed = true;
        return;
      }
      reading = true;
      try {
        do {
          owed = false;
          await reloadAgents().catch(() => undefined);
        } while (owed);
      } finally {
        reading = false;
      }
    };
    return onWorkbenchUpdate((projectId) => {
      if (projectId === currentId) void reread();
    });
  }, [currentId, reloadAgents]);

  return <PluginSectionContext.Provider value={section}>{children}</PluginSectionContext.Provider>;
}
function inventory(data: WorkbenchesResponse): SectionData {
  return {
    items: data.workbenches,
    enabled: data.enabled,
  };
}

function AgentWorkbenches({
  active,
  projectId,
  agentId,
  machineId,
  isOwner,
  changed,
  showPlugin,
  stateDir,
  importing,
  closeImport,
  update,
  sources,
  data,
}: Omit<SectionProps, "system">) {
  const [openPart, setOpenPart] = useState<PartRef | null>(null);
  const openWorkbench = data.items.find((item) => item.id === openPart?.name);
  const allEnabled = data.enabled;
  const workbenchRows = useWorkbenchRows({
    agentId,
    onChanged: changed,
    onSwitched: (workbench) =>
      update((current) => ({
        ...current,
        items: current.items.map((w) => (w.id === workbench.id ? workbench : w)),
      })),
    allEnabled,
    canSwitch: isOwner,
    sourceOf: (id) => sources.get(id),
    onOpenFiles: setOpenPart,
    onShowPlugin: (name) => {
      setOpenPart(null);
      showPlugin(name);
    },
  });
  const workbenchesSwitch = useInstantSetting(allEnabled ?? true, async (enabled: boolean) => {
    const response = await setWorkbenchesEnabled(projectId, agentId, enabled, machineId);
    update(() => inventory(response));
  });
  if (!active) return null;
  return (
    <>
      {/* A server older than the switches says nothing about them, and gets none. */}
      {allEnabled !== undefined && (
        <ToggleRow
          variant="card"
          label={S.workbenches.enableAll}
          info={S.workbenches.enableAllHint}
          checked={workbenchesSwitch.value}
          disabled={workbenchesSwitch.busy || !isOwner}
          onChange={(next) => void workbenchesSwitch.set(next)}
        />
      )}
      <SettingsList
        label={S.agentPlugins.subPages.workbenches}
        empty={S.agentPlugins.workbenchesEmpty}
      >
        {data.items.map(workbenchRows.row)}
      </SettingsList>

      {openPart && openWorkbench && (
        <PartFilesDialog
          projectId={projectId}
          machineId={machineId}
          stateDir={stateDir}
          part={openPart}
          actions={workbenchRows.detailActions(openWorkbench, openPart.title)}
          onClose={() => setOpenPart(null)}
        />
      )}
      {workbenchRows.modals}
      {importing && (
        <WorkbenchImportDialog
          projectId={projectId}
          agentId={agentId}
          machineId={machineId}
          onClose={() => closeImport()}
          onImported={(workbench) => {
            closeImport();
            // Its files are written either way; a load that failed says so instead of a success,
            // and offers its report.
            if (workbench.error === null) toastSuccess(S.workbenches.importDoneToast);
            else
              toastFailure(
                toldFailure(
                  S.workbenches.importLoadFailedToast(workbench.error),
                  workbenchLoadFailure({
                    workbenchId: workbench.id,
                    machineId,
                    error: workbench.error,
                  }),
                ),
              );
            void changed();
          }}
        />
      )}
    </>
  );
}
