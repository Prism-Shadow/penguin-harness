import { useLocation, useNavigate } from "react-router";

/**
 * The search parameter that opens the create-Project dialog over whatever page is shown. The
 * dialog belongs to the Projects module, which mounts it as a layer; a page in another module
 * (the chat page's no-Project state) opens it by URL, as Project settings are opened.
 */
export const PROJECT_CREATE_PARAM = "newProject";

/** Opens the create-Project dialog, keeping the page underneath so closing returns to it. */
export function useOpenCreateProject() {
  const location = useLocation();
  const navigate = useNavigate();
  return () => {
    const params = new URLSearchParams(location.search);
    params.set(PROJECT_CREATE_PARAM, "1");
    void navigate(
      { pathname: location.pathname, search: params.toString(), hash: location.hash },
      {
        state: { ...location.state, projectCreateEntry: true },
        preventScrollReset: true,
      },
    );
  };
}
