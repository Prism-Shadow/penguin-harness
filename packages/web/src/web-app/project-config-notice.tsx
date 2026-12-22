/**
 * Says that the current Project's config file cannot be read, across the top of every page: which
 * file and line to mend, and a button that reads it again. Until then the Project runs on nothing
 * its file says, so models, defaults and new Sessions are all refused; the Project list is the one
 * read that answers and carries why (`ProjectSummary.configFault`).
 */
import { useRef, useState } from "react";
import type { ProjectSummary } from "@prismshadow/penguin-server/api";
import { AlertBanner, AlertDescription, Button } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { S } from "../lib/strings";
import { usePresence } from "../lib/swap-fade";
import { toastApiError } from "../lib/toast-api-error";
import { useProject } from "../state/project";

export function ProjectConfigNotice() {
  const { currentProject, reloadProjects } = useProject();
  const [reading, setReading] = useState(false);
  const fault = currentProject?.configFault;
  // The words stay while the notice leaves.
  const lastFault = useRef(fault);
  if (fault !== undefined) lastFault.current = fault;
  const said = lastFault.current;
  const ref = useRef<HTMLDivElement>(null);
  const mounted = usePresence(ref, fault !== undefined);
  if (!mounted || said === undefined) return null;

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
    <AlertBanner ref={ref} variant="destructive" data-banner inert={fault === undefined}>
      <TriangleAlertIcon />
      <AlertDescription className="flex flex-wrap items-center gap-x-3 wrap-anywhere">
        {S.errors.projectConfigUnreadable(said.file, said.line)}
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0"
          disabled={reading}
          onClick={() => void retry()}
        >
          {S.common.retry}
        </Button>
      </AlertDescription>
    </AlertBanner>
  );
}

/**
 * Counts how often the current Project's config file became readable again while it was current.
 * As the page's key it makes the page ask again for what was refused.
 */
export function useConfigMended(project: ProjectSummary | null): number {
  const broken = project?.configFault !== undefined ? project.projectId : null;
  const [last, setLast] = useState(broken);
  const [times, setTimes] = useState(0);
  if (broken !== last) {
    setLast(broken);
    if (broken === null && project?.projectId === last) setTimes(times + 1);
  }
  return times;
}
