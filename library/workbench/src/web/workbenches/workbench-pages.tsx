import { useImperativeHandle, useState, type ReactNode, type Ref } from "react";
import { AppWindow, WindowStack } from "@prismshadow/penguin-ui";
import type { WorkbenchTab } from "@prismshadow/penguin-web/internal";
import { WorkbenchFrame } from "./workbench-frame";

export type WorkbenchPagesHandle = { close: (matches: (id: string) => boolean) => void };

/** A tab names the renderer, not the document: two inputs can open the same tab.
 * Mount only visited documents. Losing the renderer ends the visit, even while hidden. */
export function WorkbenchPages({
  active,
  projectId,
  agentId,
  resolve,
  onDocumentReady,
  children,
  ref,
  ...frame
}: {
  active?: string;
  projectId: string;
  agentId: string;
  resolve: (id: string) => WorkbenchTab | undefined;
  onDocumentReady?: (id: string, doc: Document) => void;
  children?: ReactNode;
  ref?: Ref<WorkbenchPagesHandle>;
}) {
  const [open, setOpen] = useState<{ id: string; tab: WorkbenchTab }[]>([]);
  useImperativeHandle(ref, () => ({
    close: (matches) => setOpen((pages) => pages.filter(({ id }) => !matches(id))),
  }));
  const pages = open.filter(({ id, tab }) => {
    const current = resolve(id);
    return current && current.tabId === tab.tabId && current.uiRev === tab.uiRev;
  });
  const tab = active === undefined ? undefined : resolve(active);
  if (active !== undefined && tab && !pages.some((p) => p.id === active)) {
    pages.push({ id: active, tab });
    setOpen(pages);
  } else if (pages.length !== open.length) setOpen(pages);

  return (
    <WindowStack className="h-full min-w-0">
      {children && <AppWindow shown={!tab}>{children}</AppWindow>}
      {pages.map(({ id, tab }) => (
        <AppWindow key={id} shown={id === active}>
          <WorkbenchFrame
            projectId={projectId}
            agentId={agentId}
            tab={tab}
            onDocumentReady={(doc) => onDocumentReady?.(id, doc)}
          />
        </AppWindow>
      ))}
    </WindowStack>
  );
}
