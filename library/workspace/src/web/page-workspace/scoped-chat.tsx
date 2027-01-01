import { Activity, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { EmptyState, Spinner } from "@prismshadow/penguin-ui";
import {
  getSession,
  apiErrorText,
  PageIdentity,
  pageSessionId,
  focusSessionMachine,
  S,
  useProject,
} from "@prismshadow/penguin-web/internal";
import type { OpenPage } from "@prismshadow/penguin-web/internal";

/** A full-page chat reached from a machine-qualified workbench can be reloaded on that same machine. */
export function ScopedChat({ page, children }: { page: OpenPage; children: ReactNode }) {
  if (!page.id.startsWith("scoped-chat:")) return children;
  return <QualifiedSession page={page}>{children}</QualifiedSession>;
}

function QualifiedSession({ page, children }: { page: OpenPage; children: ReactNode }) {
  const project = useProject().currentProject?.projectId;
  const query = new URL(page.path, window.location.origin).searchParams;
  const targetProject = query.get("project");
  const machineId = query.get("machine") || null;
  const id = pageSessionId(page);
  const [session, setSession] = useState(page.sessionHost?.session ?? null);
  // Undefined while checking, null once this visit has been authorized.
  const [error, setError] = useState<string | null>();
  // Activity restarts this effect when the page returns. The named machine, not the
  // retained row or a same-id sidebar entry, says which view to open.
  useEffect(() => {
    if (!project || project !== targetProject) return;
    let current = true;
    void getSession(id, machineId)
      .then(({ session }) => {
        if (!current) return;
        if (session.projectId !== project || session.sessionId !== id) {
          setError(S.chat.sessionNotFound);
          return;
        }
        setError(null);
        setSession(session);
      })
      .catch((reason: unknown) => {
        if (current) setError(apiErrorText(reason));
      });
    return () => {
      current = false;
      setError(undefined);
    };
  }, [project, targetProject, id, machineId]);
  const ready = error === null && session !== null && project === targetProject;
  useLayoutEffect(() => {
    if (ready) return focusSessionMachine(id, machineId);
  }, [ready, id, machineId]);
  if (error || (project && project !== targetProject))
    return <EmptyState title={error ?? S.chat.sessionNotFound} />;
  // Keep the draft mounted, but do not read history or show the old chat while checking.
  const sessionHost = session && { session, machineId, isolatedDraft: true };
  return (
    <>
      {!ready && <Spinner label={S.common.loading} />}
      {sessionHost && (
        <Activity mode={ready ? "visible" : "hidden"}>
          <PageIdentity.Provider value={{ ...page, sessionHost, setSession }}>
            {children}
          </PageIdentity.Provider>
        </Activity>
      )}
    </>
  );
}
