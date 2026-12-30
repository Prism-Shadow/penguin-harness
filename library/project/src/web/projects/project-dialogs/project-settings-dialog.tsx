import { useState } from "react";
import { ICONS, PagedDialog, guardLeave, useGuardedClose } from "@prismshadow/penguin-ui";
import { S, useProject } from "@prismshadow/penguin-web/internal";
import { PROJECT_SETTINGS_SCOPE } from "./shared";
import { GeneralSection } from "./general-section";
import { MembersSection } from "./members-section";
import type { ProjectSettingsSection } from "../module";
import { MultimodalModelsSection } from "./multimodal-models-section";
import { SecurityPolicySection } from "./security-policy-section";

export type Sections = readonly (ProjectSettingsSection & { key: string })[];

interface ProjectSettingsProps {
  sections?: Sections;
  onClose: () => void;
  initialTab?: string;
  onSelectTab?: (tab: string) => void;
}

export function ProjectSettingsDialog({
  open,
  ...props
}: ProjectSettingsProps & { open: boolean }) {
  return open ? <ProjectSettingsBody {...props} /> : null;
}

export function ProjectSettingsBody({
  onClose,
  sections = [],
  initialTab = "general",
  onSelectTab,
}: ProjectSettingsProps) {
  const { currentProject } = useProject();
  const [localTab, setLocalTab] = useState<string>(initialTab);
  const tab = onSelectTab ? initialTab : localTab;
  const requestClose = useGuardedClose(onClose, PROJECT_SETTINGS_SCOPE);

  const projectId = currentProject?.projectId;
  const isOwner = currentProject?.role === "owner";
  if (!currentProject || !projectId) return null;

  // `info` is the page's semantic explanation, disclosed by a "?" beside the pane heading —
  // the only title these pages have, since each section renders its rows without repeating it.
  const tabs = [
    { key: "general", label: S.project.settingsTabGeneral, icon: ICONS.gear },
    { key: "members", label: S.project.settingsTabMembers, icon: ICONS.users },
    ...sections.map(({ key, label, icon }) => ({ key, label: label(), icon })),
    { key: "multimodal", label: S.voice.models, icon: ICONS.chip, info: S.voice.modelHelp },
    { key: "security", label: S.project.settingsTabSecurity, icon: ICONS.shieldCheck, info: S.project.commandPolicyInfo },
  ];
  if (!tabs.some((item) => item.key === tab)) return null;
  const Section = sections.find((item) => item.key === tab)?.Section;

  // The Settings dialog's shell: the rail stays put beside the pane, and only the pane scrolls.
  return (
    <PagedDialog
      open
      onClose={requestClose}
      title={S.project.settingsTitle}
      groups={[{ key: "project", items: tabs }]}
      active={tab}
      onSelect={(key) => {
        if (key !== tab)
          void guardLeave(() => (onSelectTab ?? setLocalTab)(key), PROJECT_SETTINGS_SCOPE);
      }}
    >
      {tab === "general" && (
        <GeneralSection projectId={projectId} isOwner={isOwner} onClose={onClose} />
      )}
      {tab === "members" && <MembersSection projectId={projectId} isOwner={isOwner} />}
      {Section && <Section projectId={projectId} isOwner={isOwner} scope={PROJECT_SETTINGS_SCOPE} />}
      {tab === "multimodal" && (
        <MultimodalModelsSection projectId={projectId} owner={isOwner} />
      )}
      {tab === "security" && (
        <SecurityPolicySection projectId={projectId} isOwner={isOwner} />
      )}
    </PagedDialog>
  );
}
