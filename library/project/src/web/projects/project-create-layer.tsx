/**
 * The create-Project dialog opened by URL (`?newProject=1`, lib/project-create-location.ts):
 * for a page outside this module — the chat page's no-Project state — that offers to create a
 * Project. The switcher opens the same dialog itself; both switch to the new Project once made.
 */
import { useLocation, useNavigate } from "react-router";
import {
  leaveRunningPages,
  PROJECT_CREATE_PARAM,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { CreateProjectDialog } from "./project-dialogs/create-project-dialog";

export function ProjectCreateLayer() {
  const location = useLocation();
  const navigate = useNavigate();
  const { reloadProjects, setCurrentProjectId } = useProject();
  const params = new URLSearchParams(location.search);
  if (!params.has(PROJECT_CREATE_PARAM)) return null;
  const close = () => {
    if (location.state?.projectCreateEntry) {
      void navigate(-1);
      return;
    }
    params.delete(PROJECT_CREATE_PARAM);
    void navigate(
      { pathname: location.pathname, search: params.toString(), hash: location.hash },
      { replace: true, state: location.state, preventScrollReset: true },
    );
  };
  return (
    <CreateProjectDialog
      open
      onClose={close}
      onCreated={(projectId, away) => {
        if (away) {
          void reloadProjects();
          return;
        }
        close();
        void reloadProjects().then(() =>
          leaveRunningPages(() => setCurrentProjectId(projectId), projectId),
        );
      }}
    />
  );
}
