/**
 * A step trail: where a short guided flow stands, the way an installer's header shows it — each
 * step's number and name in a row, the steps behind ticked, the current one in the accent and
 * marked `aria-current="step"`, the ones ahead muted. It is a reading, not a control: going back
 * is the flow's own button, so a step is never clickable here.
 *
 * On a narrow screen the names of the steps that are not current drop out and only their marks
 * stay, so four steps fit a phone's dialog on one line.
 */
import { CheckIcon } from "../../icons/marks/marks";

export function StepTrail({
  steps,
  current,
  label,
  className = "",
}: {
  /** The steps' names, in order. */
  steps: readonly string[];
  /** The index of the step on screen; one past the last means every step is done. */
  current: number;
  /** The trail's accessible name ("Installation steps"). */
  label: string;
  className?: string;
}) {
  return (
    <ol aria-label={label} className={`flex items-center gap-2 text-xs ${className}`}>
      {steps.map((step, i) => {
        const state = i < current ? "done" : i === current ? "current" : "ahead";
        return (
          <li
            key={step}
            className={`flex items-center gap-2 ${i > 0 ? "min-w-0 flex-1" : "shrink-0"}`}
            {...(state === "current" ? { "aria-current": "step" as const } : {})}
            data-step-state={state}
          >
            {i > 0 && <span aria-hidden className="h-px min-w-2 flex-1 bg-line" />}
            <span
              aria-hidden
              className={`flex size-5 shrink-0 items-center justify-center rounded-full border tabular-nums ${
                state === "ahead"
                  ? "border-line text-fg-subtle"
                  : state === "current"
                    ? "border-accent font-semibold text-accent"
                    : "border-accent bg-accent text-accent-fg"
              }`}
            >
              {state === "done" ? <CheckIcon size={11} /> : i + 1}
            </span>
            <span
              className={`shrink-0 whitespace-nowrap ${
                state === "current"
                  ? "font-medium text-fg"
                  : "max-sm:sr-only " + (state === "done" ? "text-fg-muted" : "text-fg-subtle")
              }`}
            >
              {step}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
