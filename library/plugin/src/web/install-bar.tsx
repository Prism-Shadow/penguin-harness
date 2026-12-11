/**
 * A server install's staged bar, at whichever size its surface has room for: the install sheet
 * draws it full width under the plugin's name, the market card draws the same bar under its
 * words, and a package update draws it in its confirmation. One plan and one
 * reading of the server's reports feed all three (install-progress.ts), so they never disagree.
 */
import { useRef } from "react";

import { StagedProgress, StagedProgressStage } from "@prismshadow/penguin-kit";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import {
  furthest,
  installBar,
  installReading,
  placeOf,
  planStages,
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
  size = "sm",
  label,
  valueText,
}: {
  plan: readonly InstallStep[];
  phase: InstallPhase;
  /** The server's last report: the running install's, or the one a failed install stopped at. */
  stage: InstallStage | null | undefined;
  progress: DownloadProgress | null | undefined;
  /** `xs` is the card's hairline under its action's words; `sm` the kit's bar. */
  size?: "xs" | "sm";
  label: string;
  valueText?: string | undefined;
}) {
  // The furthest place this attempt has reached: a later report never draws the bar behind it.
  // A new attempt starts over, which is the one time the bar may empty.
  const reached = useRef<BarPlace | null>(null);
  const reported = placeOf(plan, installReading(stage, progress));
  const place = phase === "running" ? furthest(reached.current, reported) : reported;
  reached.current = phase === "running" ? place : null;
  const bar = installBar(plan, phase, phase === "running" || phase === "failed" ? place : null);
  return (
    <StagedProgress
      value={bar.current}
      {...(bar.value !== undefined ? { stageValue: bar.value } : {})}
      status={bar.status}
      aria-label={label}
      {...(valueText !== undefined ? { "aria-valuetext": valueText } : {})}
    >
      {planStages(plan).map((stage) => (
        <StagedProgressStage
          key={stage.key}
          data-stage={stage.key}
          weight={stage.weight ?? 1}
          className={size === "xs" ? "h-0.5" : undefined}
        />
      ))}
    </StagedProgress>
  );
}
