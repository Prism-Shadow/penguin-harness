/**
 * An install's staged bar, at whichever size its surface has room for: the plugin's button draws
 * it along its bottom edge, and the install's popover draws it full width over the sentence saying
 * the step. One plan and one reading of the reports feed both (install-progress.ts), so they never
 * disagree.
 */
import { useRef } from "react";

import { StagedProgress } from "@prismshadow/penguin-ui";
import type { ProgressBarSize } from "@prismshadow/penguin-ui";
import type { InstallStage } from "../../api/endpoints";
import {
  furthest,
  installBar,
  installReading,
  placeOf,
  planStages,
  type AttachProgress,
  type BarPlace,
  type DownloadProgress,
  type InstallPhase,
  type InstallStep,
} from "./install-progress";

export function InstallProgress({
  plan,
  phase,
  stage,
  progress,
  attach = null,
  removingServer = false,
  size = "sm",
  label,
  valueText,
}: {
  plan: readonly InstallStep[];
  phase: InstallPhase;
  /** The server's last report: the running install's, or the one a failed install stopped at. */
  stage: InstallStage | null | undefined;
  progress: DownloadProgress | null | undefined;
  /** Adding to the chosen agents (or taking it off them), once that stage is reached; null before. */
  attach?: AttachProgress | null;
  /** An uninstall taking the server's copy away: its last stage. */
  removingServer?: boolean;
  size?: ProgressBarSize;
  label: string;
  valueText?: string | undefined;
}) {
  // The furthest place this attempt has reached: a later report never draws the bar behind it.
  // A new attempt starts over, which is the one time the bar may empty.
  const reached = useRef<BarPlace | null>(null);
  const reported = placeOf(plan, installReading(stage, progress, attach, removingServer));
  const place = phase === "running" ? furthest(reached.current, reported) : reported;
  reached.current = phase === "running" ? place : null;
  const bar = installBar(plan, phase, phase === "running" || phase === "failed" ? place : null);
  return (
    <StagedProgress
      stages={planStages(plan)}
      current={bar.current}
      {...(bar.value !== undefined ? { value: bar.value } : {})}
      status={bar.status}
      size={size}
      label={label}
      {...(valueText !== undefined ? { valueText } : {})}
    />
  );
}
