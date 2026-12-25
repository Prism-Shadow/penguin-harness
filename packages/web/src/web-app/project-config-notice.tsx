/**
 * Says that the current Project's config file cannot be read, in the strip over every page
 * (page-strip.tsx): behind its "?" is which file and line to mend, and its button reads it again.
 * Until then the Project runs on nothing its file says, so models, defaults and new Sessions are
 * all refused; the Project list is the one read that answers and carries why
 * (`ProjectSummary.configFault`). It is asked for once the page is on screen, so the notice comes
 * later and must move nothing.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ProjectSummary } from "@prismshadow/penguin-server/api";
import { AlertTitle, Button, InfoPopover } from "@prismshadow/penguin-kit";
import { hasUnsaved } from "@prismshadow/penguin-ui";
import { TriangleAlertIcon } from "lucide-react";
import { notifyModelsChanged } from "../lib/default-models-request";
import { useServerReach } from "../lib/server-reach";
import { S } from "../lib/strings";
import { toastApiError } from "../lib/toast-api-error";
import { useProject } from "../state/project";
import { PageStrip } from "./page-strip";

/** `pageId` names the page's <main>, where the keyboard goes when the notice leaves. */
export function ProjectConfigNotice({ pageId }: { pageId: string }) {
  const { currentProject, reloadProjects } = useProject();
  const reach = useServerReach();
  const [reading, setReading] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const fault = currentProject?.configFault;
  const more = fault && S.errors.projectConfigUnreadable(fault.file, fault.line);
  // The button goes with the notice: a keyboard that is still on it moves on to the page.
  useLayoutEffect(() => {
    if (fault !== undefined || button.current !== document.activeElement) return;
    document.getElementById(pageId)?.focus({ preventScroll: true });
  }, [fault, pageId]);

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
    <PageStrip
      show={fault !== undefined && reach === "here"}
      variant="destructive"
      data-project-config=""
    >
      <TriangleAlertIcon className="shrink-0" />
      <AlertTitle className="truncate">{S.errors.projectConfigTitle}</AlertTitle>
      <span className="sr-only">{more}</span>
      <InfoPopover subject={S.errors.projectConfigTitle} side="bottom" align="start">
        <span className="wrap-anywhere">{more}</span>
      </InfoPopover>
      <Button
        ref={button}
        type="button"
        variant="link"
        size="xs"
        className="ms-auto"
        disabled={reading}
        focusableWhenDisabled
        onClick={() => void retry()}
      >
        {S.common.retry}
      </Button>
    </PageStrip>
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
