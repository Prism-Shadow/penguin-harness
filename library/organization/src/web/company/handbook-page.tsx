/**
 * The organization handbook — `handbook/` in the organization directory, the company's
 * knowledge base — is the Workspace Files panel itself, browsing that directory: the same
 * `WorkspaceBrowser` over the directory-addressed file routes, so its tree, search, toolbar, path
 * bar, preview (Markdown in the reader, with its outline and find in the path bar), editor,
 * menus, uploads and keys are the Files panel's by construction rather than lookalikes. The
 * handbook's listing route names the directory; the Files panel's routes take the same Project
 * access the handbook's do.
 *
 * What is the handbook's own is what the Files panel has no counterpart for: the index
 * (`README.md`) stays where it is — no rename, move or delete is offered on it, since every
 * trigger tells an employee to read it — and it opens on arrival; and no conversation sits beside
 * the page, so nothing offers to add a file to one. A relative link between documents opens the
 * linked document in place, as it does for any Workspace file.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
  Skeleton,
} from "@prismshadow/penguin-kit";
import { api, S, useDocumentTitle, failureNode } from "@prismshadow/penguin-web/internal";

import { WorkspaceBrowser } from "@prismshadow/penguin-library-workspace/web";
import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";

import { useOrg } from "./org-layout";

/** The index, `handbook/README.md`: opened on arrival, and kept where it is. */
const HANDBOOK_INDEX = "README.md";

/** What the handbook's Files panel keeps in place. */
const PROTECTED = new Set([HANDBOOK_INDEX]);

export function HandbookPage() {
  const { projectId, orgId, org } = useOrg();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.handbook}` : S.nav.org.handbook);
  /** The handbook directory's absolute path, once the listing has named it. */
  const [dir, setDir] = useState<string | null>(null);
  const [error, setError] = useState<ReactNode>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setDir((await api.listOrgHandbookFiles(projectId, orgId)).dir);
    } catch (e) {
      setError(failureNode(e, { what: "an organization's handbook could not be listed" }));
    }
  }, [projectId, orgId]);

  // Another organization's handbook must not linger while this one loads.
  useEffect(() => {
    setDir(null);
    void load();
  }, [load]);

  // One request per directory: the panel opens the index the first time it is shown.
  const openIndex = useMemo(() => (dir === null ? null : { path: HANDBOOK_INDEX }), [dir]);

  // The placeholder rows give way to the browser (or to why it could not open) with a fade in
  // the box that holds both.
  const box = useRef<HTMLDivElement>(null);
  useSwapFade(box, dir !== null ? "ready" : error !== null ? "error" : "loading");

  return (
    <div ref={box} className="h-full min-h-0">
      {/* The page's name, in the window's top row. A phone has no such row, and its bar names it. */}
      <div hidden>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{S.nav.org.handbook}</PageHeaderTitle>
          </PageHeaderContent>
        </PageHeader>
      </div>
      {dir === null ? (
        error !== null ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{S.company.handbook.loadFailed}</EmptyTitle>
              <EmptyDescription>{error}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" variant="outline" onClick={() => void load()}>
                {S.common.retry}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="space-y-2 p-4" aria-busy="true">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-5" />
            ))}
          </div>
        )
      ) : (
        <WorkspaceBrowser
          scope={{ kind: "workspace", projectId, workspace: dir, machineId: null }}
          openRequest={openIndex}
          protectedPaths={PROTECTED}
          rootLabel={S.nav.org.handbook}
        />
      )}
    </div>
  );
}
