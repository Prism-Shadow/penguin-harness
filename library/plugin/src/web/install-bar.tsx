/**
 * A server install's staged bar: under a market card's words, and in a package update's
 * confirmation.
 */
import { useRef } from "react";

import { StagedProgress, StagedProgressStage } from "@prismshadow/penguin-kit";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import {
  STEP_WEIGHT,
  furthest,
  installReading,
  placeOf,
  serverPlace,
  type BarPlace,
  type DownloadProgress,
  type InstallStep,
} from "./install-progress";

export function InstallProgress({
  plan,
  stage,
  progress,
  label,
  valueText,
}: {
  plan: readonly InstallStep[];
  /** The server's last report. */
  stage: InstallStage | null | undefined;
  progress: DownloadProgress | null | undefined;
  label: string;
  valueText?: string;
}) {
  // The furthest place this attempt has reached: a later report never draws the bar behind it.
  const reached = useRef<BarPlace | null>(null);
  reached.current = furthest(reached.current, placeOf(plan, installReading(stage, progress)));
  const { current, value } = serverPlace(plan, reached.current);
  return (
    <StagedProgress
      value={current}
      {...(value !== null ? { stageValue: value } : {})}
      status="running"
      aria-label={label}
      {...(valueText !== undefined ? { "aria-valuetext": valueText } : {})}
    >
      {plan.map((step) => (
        <StagedProgressStage key={step} data-stage={step} weight={STEP_WEIGHT[step]} />
      ))}
    </StagedProgress>
  );
}
