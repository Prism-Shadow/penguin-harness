/**
 * Says that the current Project's config file cannot be read, across the top of every page: which
 * file and line to mend, and a button that reads it again. Until then the Project runs on nothing
 * its file says, so models, defaults and new Sessions are all refused; the Project list is the one
 * read that answers and carries why (`ProjectSummary.configFault`).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { ProjectSummary } from "@prismshadow/penguin-server/api";
import { AlertBanner, AlertDescription, Button } from "@prismshadow/penguin-kit";
import { hasUnsaved } from "@prismshadow/penguin-ui";
import { TriangleAlertIcon } from "lucide-react";
import { notifyModelsChanged } from "../lib/default-models-request";
import { S } from "../lib/strings";
import { usePresence } from "../lib/swap-fade";
import { toastApiError } from "../lib/toast-api-error";
import { useProject } from "../state/project";

/** Whether the notice is shown, whether it is still on the page, as it is while it closes, and its box. */
export function useConfigNotice(project: ProjectSummary | null) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = project?.configFault !== undefined;
  return { ref, shown, mounted: usePresence(ref, shown) };
}

/** `pageId` names the page's <main>, where the keyboard goes when the notice leaves. */
export function ProjectConfigNotice({
  ref,
  pageId,
  className,
}: {
  ref: RefObject<HTMLDivElement | null>;
  pageId: string;
  className?: string | undefined;
}) {
  const { currentProject, reloadProjects } = useProject();
  const [reading, setReading] = useState(false);
  const fault = currentProject?.configFault;
  // The words stay while the notice leaves.
  const lastFault = useRef(fault);
  if (fault !== undefined) lastFault.current = fault;
  const said = lastFault.current;
  // The button goes with the notice: a keyboard that is still on it moves on to the page.
  useLayoutEffect(() => {
    if (fault !== undefined || !ref.current?.contains(document.activeElement)) return;
    document.getElementById(pageId)?.focus({ preventScroll: true });
  }, [fault, pageId, ref]);
  if (said === undefined) return null;

  const retry = async () => {
    setReading(true);
    try {
      await reloadProjects();
    } catch (err) {
      toastApiError(err);
    } finally {
      setReading(false);
    }
  };
  return (
    <AlertBanner
      ref={ref}
      variant="destructive"
      data-banner
      inert={fault === undefined}
      className={className}
    >
      <TriangleAlertIcon />
      <AlertDescription className="flex flex-wrap items-center gap-x-3 wrap-anywhere">
        {S.errors.projectConfigUnreadable(said.file, said.line)}
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0"
          // Not `disabled`, which would take the keyboard's focus away.
          aria-disabled={reading || undefined}
          onClick={() => {
            if (!reading) void retry();
          }}
        >
          {S.common.retry}
        </Button>
      </AlertDescription>
    </AlertBanner>
  );
}

/**
 * Counts how often the current Project's config file became readable again while it was current,
 * so the pages that were refused can start over (`PageArea`), and tells whoever stays open that
 * the Project's models can be read again. A mending that finds words in a form which are not saved
 * is not counted: the page holding them stays as it is.
 */
export function useConfigMended(project: ProjectSummary | null): number {
  const broken = project?.configFault !== undefined ? project.projectId : null;
  const [last, setLast] = useState(broken);
  const [mended, setMended] = useState({ startOver: 0, projectId: "" });
  if (broken !== last) {
    setLast(broken);
    if (broken === null && last !== null && project?.projectId === last)
      setMended({ startOver: mended.startOver + (hasUnsaved() ? 0 : 1), projectId: last });
  }
  useEffect(() => {
    if (mended.projectId !== "") notifyModelsChanged(mended.projectId);
  }, [mended]);
  return mended.startOver;
}
