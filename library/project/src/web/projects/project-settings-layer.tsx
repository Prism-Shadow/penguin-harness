import { useLocation, useNavigate } from "react-router";
import { PROJECT_SETTINGS_PARAM, useProject } from "@prismshadow/penguin-web/internal";
import {
  ProjectSettingsDialog,
  type Sections,
} from "./project-dialogs/project-settings-dialog";

export function ProjectSettingsLayer({ sections }: { sections: Sections }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { currentProject } = useProject();
  const params = new URLSearchParams(location.search);
  const section = params.get(PROJECT_SETTINGS_PARAM);
  if (!currentProject || !section) return null;
  const replaceSearch = () =>
    void navigate(
      { pathname: location.pathname, search: params.toString(), hash: location.hash },
      {
        replace: true,
        state: location.state,
        preventScrollReset: true,
      },
    );
  const select = (tab: string) => {
    params.set(PROJECT_SETTINGS_PARAM, tab);
    replaceSearch();
  };
  const close = () => {
    if (location.state?.projectSettingsEntry) {
      void navigate(-1);
      return;
    }
    params.delete(PROJECT_SETTINGS_PARAM);
    replaceSearch();
  };
  return (
    <ProjectSettingsDialog
      key={currentProject.projectId}
      open
      sections={sections}
      initialTab={section}
      onSelectTab={select}
      onClose={close}
    />
  );
}
