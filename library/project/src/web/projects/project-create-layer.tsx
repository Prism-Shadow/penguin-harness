/**
 * The create-Project dialog opened by URL (`?newProject=1`, lib/project-create-location.ts):
 * for a page outside this module — the chat page's no-Project state — that offers to create a
 * Project. The switcher uses this same entry.
 */
import { useLocation, useNavigate } from "react-router";
import { PROJECT_CREATE_PARAM } from "@prismshadow/penguin-web/internal";
import { CreateProjectDialog } from "./project-dialogs/create-project-dialog";

export function ProjectCreateLayer() {
  const location = useLocation();
  const navigate = useNavigate();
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
  return <CreateProjectDialog key={location.key} onClose={close} />;
}
