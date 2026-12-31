import { guardLeave, useGuardedClose } from "@prismshadow/penguin-kit";
import { PagedDialog } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { S, useProject } from "@prismshadow/penguin-web/internal";
import { PROJECT_SETTINGS_SCOPE } from "./shared";
import { GeneralSection } from "./general-section";
import { MembersSection } from "./members-section";
import { ChatDefaultsSection } from "./chat-defaults-section";
import { MultimodalModelsSection } from "./multimodal-models-section";
import { SecurityPolicySection } from "./security-policy-section";

/** The pages in the rail's order, each key also the drawing beside its name and the `?projectSettings=` value. */
const TABS = ["general", "members", "defaults", "multimodal", "security"] as const;
export type SettingsTab = (typeof TABS)[number];

/** Whether a search parameter names one of the dialog's tabs. */
export function isSettingsTab(value: string): value is SettingsTab {
  return (TABS as readonly string[]).includes(value);
}

/** `info` is what the "?" beside the page's heading says. */
function tabWords(tab: SettingsTab): { label: string; info?: string } {
  switch (tab) {
    case "general":
      return { label: S.project.settingsTabGeneral };
    case "members":
      return { label: S.project.settingsTabMembers };
    case "defaults":
      return { label: S.project.settingsTabDefaults, info: S.project.chatDefaultsHint };
    case "multimodal":
      return { label: S.voice.models, info: S.voice.modelHelp };
    case "security":
      return { label: S.project.settingsTabSecurity, info: S.project.commandPolicyInfo };
  }
}

export function ProjectSettingsDialog({
  tab,
  onSelectTab,
  onClose,
}: {
  tab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  onClose: () => void;
}) {
  const { currentProject } = useProject();
  const requestClose = useGuardedClose(onClose, PROJECT_SETTINGS_SCOPE);
  if (!currentProject) return null;
  const { projectId } = currentProject;
  const isOwner = currentProject.role === "owner";
  return (
    <PagedDialog
      open
      onClose={requestClose}
      title={S.project.settingsTitle}
      aboutLabel={S.settings.aboutPage}
      groups={[
        { key: "project", items: TABS.map((key) => ({ key, icon: key, ...tabWords(key) })) },
      ]}
      active={tab}
      onSelect={(key) => {
        if (key !== tab) void guardLeave(() => onSelectTab(key), PROJECT_SETTINGS_SCOPE);
      }}
    >
      {tab === "general" && (
        <GeneralSection projectId={projectId} isOwner={isOwner} onClose={onClose} />
      )}
      {tab === "members" && <MembersSection projectId={projectId} isOwner={isOwner} />}
      {tab === "defaults" && <ChatDefaultsSection projectId={projectId} isOwner={isOwner} />}
      {tab === "multimodal" && <MultimodalModelsSection projectId={projectId} owner={isOwner} />}
      {tab === "security" && <SecurityPolicySection projectId={projectId} isOwner={isOwner} />}
    </PagedDialog>
  );
}
