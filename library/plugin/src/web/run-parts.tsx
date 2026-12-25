/**
 * The two pieces an install and an uninstall run both draw (plugin-install-guide.tsx,
 * uninstall-run.tsx), in the kit's parts, as the Machines detail draws a job:
 *
 * - `RunSteps`: the run's steps on a vertical kit `Stepper`, each done, current (a spinner),
 *   failed, stopped by a cancel (a dash) or to come; a step may carry a quiet aside (the
 *   download's amount) and, once it failed, why. `data-step` and `data-state` name each step for whatever reads the markup.
 * - `RunLog`: the run's log folded under a kit `Collapsible` until asked ("Show log"), the kit's
 *   `LogView` inside and a `CopyButton` for the whole of it while open. `data-log-fold` says
 *   whether it is open.
 */
import { useState, type ReactNode } from "react";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  CopyButton,
  LogView,
  LogViewContent,
  Separator,
  Spinner,
  type StepStatus,
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, MinusIcon } from "lucide-react";
import type { RunStepState } from "./install-run";

export type { RunStepState };

/** One step as the line draws it. */
export interface RunStepView {
  key: string;
  name: string;
  state: RunStepState;
  /** A quiet word beside the name while it runs (the download's amount). */
  aside?: ReactNode;
  /** Why it failed, under its name. */
  detail?: ReactNode;
}

const STEP_STATUS: Record<RunStepState, StepStatus> = {
  done: "complete",
  current: "current",
  failed: "error",
  stopped: "upcoming",
  pending: "upcoming",
};

export function RunSteps({ label, steps }: { label: string; steps: readonly RunStepView[] }) {
  return (
    <Stepper orientation="vertical" aria-label={label}>
      {steps.map((step) => (
        <StepperItem
          key={step.key}
          status={STEP_STATUS[step.state]}
          data-step={step.key}
          data-state={step.state}
        >
          <StepperIndicator>
            {step.state === "current" ? (
              <Spinner />
            ) : step.state === "stopped" ? (
              <MinusIcon />
            ) : undefined}
          </StepperIndicator>
          <StepperContent>
            <StepperTitle className="flex flex-wrap items-baseline gap-x-2">
              <span>{step.name}</span>
              {step.aside !== undefined && (
                <span className="text-xs text-muted-foreground tabular-nums">{step.aside}</span>
              )}
            </StepperTitle>
            {step.detail !== undefined && (
              <StepperDescription className="whitespace-pre-line">{step.detail}</StepperDescription>
            )}
          </StepperContent>
        </StepperItem>
      ))}
    </Stepper>
  );
}

export function RunLog({
  lines,
  running,
  toggleLabel,
  copyLabel,
  logLabel,
}: {
  lines: readonly string[];
  running: boolean;
  toggleLabel: string;
  copyLabel: string;
  logLabel: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex flex-col gap-2"
      data-log-fold={open ? "open" : "closed"}
    >
      <Separator />
      <div className="flex items-center justify-between gap-2">
        <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group -ml-2" />}>
          {toggleLabel}
          <ChevronDownIcon className="motion-chevron group-data-[panel-open]:rotate-180" />
        </CollapsibleTrigger>
        {open && (
          <Tooltip>
            <TooltipTrigger
              render={<CopyButton value={lines.join("\n")} aria-label={copyLabel} />}
            />
            <TooltipContent>{copyLabel}</TooltipContent>
          </Tooltip>
        )}
      </div>
      {/* Kept in the page while folded, so what it holds is there to be read once asked. */}
      <CollapsibleContent keepMounted>
        <LogView>
          <LogViewContent
            lines={lines}
            highlightLast={running}
            aria-label={logLabel}
            className="max-h-60"
          />
        </LogView>
      </CollapsibleContent>
    </Collapsible>
  );
}
