/** Main's page frame, for the company's pages that aren't drawn with the kit yet. */
import type { ReactNode } from "react";
import { PageFrame, PageHeader, Skeleton } from "@prismshadow/penguin-ui";

/**
 * The page every organization page is: the package's page frame at the organization pages'
 * width, with its header — the page title, its "?" (the page's semantics, disclosed on
 * request) and the header actions on one row — and the content below. The organization's
 * name is not repeated in the title — the switcher above the sidebar already names it; the
 * overview's own hero is the one place it is.
 */
export function OrgPage({
  title,
  info,
  actions,
  wide = false,
  children,
}: {
  title: string;
  info?: string;
  actions?: ReactNode;
  /** Board-shaped pages take the whole width; the rest read better in a column. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <PageFrame width={wide ? "full" : "xl"}>
      <PageHeader title={title} info={info} actions={actions} />
      {children}
    </PageFrame>
  );
}

/** A page still fetching: placeholder bands where its header and sections will be. Shown only until the first data (or the first error) arrives. */
export function OrgPageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <Skeleton className="h-20" />
      <Skeleton className="h-24" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    </div>
  );
}

/** A section with nothing to list: one quiet line where the rows would be. */
export function OrgEmptyLine({ children }: { children: ReactNode }) {
  return <p className="py-1 text-xs text-gray-400 dark:text-gray-500">{children}</p>;
}
