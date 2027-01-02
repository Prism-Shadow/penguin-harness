/**
 * A run's steps, one per line, each marked by where the run stands: a quiet check for a step
 * done, a turning mark for the step under way, a red cross for the step that failed, a quiet
 * stop mark for the step a cancel stopped at (a choice, not a fault: no red), a dot for the steps
 * still to come. The machine dialog draws a job's steps with it, and the plugin
 * install and uninstall dialogs draw their runs with it, so the three read as one family.
 *
 * A step's name never changes while the run goes on — only its mark and ink do — so the column
 * does not jump. `aside` sits at the line's end in tabular figures (a download's percent);
 * `detail` sits under the name (a failed step's reason, in the body ink: only the mark is red).
 */
import type { ReactNode } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import { Dot } from "../../icons/dot/dot";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { Spinner } from "../../icons/spinner/spinner";

export type StepLineState = "done" | "current" | "failed" | "stopped" | "pending";

export interface StepLineStep {
  /** Stable across renders: what the line is keyed and named by in the markup (`data-step`). */
  key: string;
  name: ReactNode;
  state: StepLineState;
  /** What the spinner of a current step announces; the name when it is a string. */
  label?: string;
  /** At the line's end, in tabular figures: a download's percent. */
  aside?: ReactNode;
  /** Under the name: a failed step's reason, or what a step found. */
  detail?: ReactNode;
}

/** Each step's mark, drawn in a box of one size so the names line up whatever the mark. */
function StepMark({ step, checklist }: { step: StepLineStep; checklist: boolean }) {
  switch (step.state) {
    case "done":
      return <GlyphIcon d={ICONS.check} size={ICON_SIZE.rowLead} className="text-fg-subtle" />;
    case "current":
      if (checklist) return <Dot tone="success" size="md" />;
      return (
        <Spinner
          size="sm"
          tone="success"
          label={step.label ?? (typeof step.name === "string" ? step.name : "")}
        />
      );
    case "failed":
      return (
        <GlyphIcon d={ICONS.xCircle} size={ICON_SIZE.rowLead} className="text-tone-danger-fg" />
      );
    case "stopped":
      return <GlyphIcon d={ICONS.stopCircle} size={ICON_SIZE.rowLead} className="text-fg-muted" />;
    case "pending":
      return <Dot tone="neutral" />;
  }
}

/** The step's name in its ink: a failed step's words stay in the body ink — only its mark is red. */
const STEP_INK: Record<StepLineState, string> = {
  done: "text-fg-muted",
  current: "text-fg",
  failed: "text-fg",
  stopped: "text-fg",
  pending: "text-fg-subtle",
};

export interface StepLineProps {
  steps: readonly StepLineStep[];
  /** Use a still, more spacious checklist when a separate indicator already shows activity. */
  variant?: "default" | "checklist";
  /** The list's accessible name: what the steps are of. */
  label?: string;
  className?: string;
}

export function StepLine({ steps, label, variant = "default", className = "" }: StepLineProps) {
  const checklist = variant === "checklist";
  return (
    <ol
      aria-label={label}
      className={`${checklist ? "space-y-3" : "space-y-1.5"} text-sm ${className}`}
    >
      {steps.map((step) => (
        <li
          key={step.key}
          data-step={step.key}
          data-state={step.state}
          aria-current={step.state === "current" ? "step" : undefined}
        >
          <div
            className={`flex items-center gap-2 ${checklist && step.state === "current" ? "font-semibold" : ""}`}
          >
            <span
              style={{ width: ICON_SIZE.rowLead, height: ICON_SIZE.rowLead }}
              className="inline-flex shrink-0 items-center justify-center"
            >
              <StepMark step={step} checklist={checklist} />
            </span>
            <span className={`min-w-0 flex-1 break-words ${STEP_INK[step.state]}`}>
              {step.name}
            </span>
            {step.aside !== undefined && step.aside !== null && (
              <span
                className={`shrink-0 tabular-nums ${checklist && step.state === "current" ? "text-fg" : "text-xs text-fg-muted"}`}
              >
                {step.aside}
              </span>
            )}
          </div>
          {step.detail !== undefined && step.detail !== null && (
            <div
              className="mt-1 break-words text-sm text-fg"
              style={{ paddingLeft: ICON_SIZE.rowLead + 8 }}
            >
              {step.detail}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
