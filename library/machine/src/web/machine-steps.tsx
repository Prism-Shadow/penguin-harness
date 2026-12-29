/** The Machine sheet's two lists: a job's steps, and what a connection check found. */
import {
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Spinner,
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  cn,
  type StepStatus,
} from "@prismshadow/penguin-kit";
import { MinusIcon } from "lucide-react";
import { type Tone } from "@prismshadow/penguin-web/internal";
import type { CheckLine, JobStep, StepState } from "./machine-detail-view";

/** A tone's ink on the kit's tokens, for a mark beside words that say the same. */
export const TONE_INK: Record<Tone, string> = {
  busy: "text-muted-foreground",
  attention: "text-warning-mark",
  success: "text-success",
  link: "text-info",
  danger: "text-destructive",
  muted: "text-muted-foreground",
};

/** How the kit's stepper marks each step of the job. */
const STEP_STATUS: Record<StepState, StepStatus> = {
  done: "complete",
  current: "current",
  failed: "error",
  pending: "upcoming",
};

/** The job's steps, each marked done, current, failed or to come. */
export function JobSteps({ steps }: { steps: readonly JobStep[] }) {
  return (
    <Stepper orientation="vertical">
      {steps.map((step) => (
        <StepperItem
          key={step.phase}
          status={STEP_STATUS[step.state]}
          data-step={step.phase}
          data-state={step.state}
        >
          <StepperIndicator>{step.state === "current" ? <Spinner /> : undefined}</StepperIndicator>
          <StepperContent>
            <StepperTitle>{step.name}</StepperTitle>
          </StepperContent>
        </StepperItem>
      ))}
    </Stepper>
  );
}

/** What a connection check found: a row per check, with ssh's own words under its sentence. */
export function CheckList({ lines, alias }: { lines: readonly CheckLine[]; alias: string }) {
  return (
    <ItemGroup flush data-diagnosis={alias}>
      {lines.map((line) => {
        const Icon = line.glyph ?? MinusIcon;
        return (
          <Item key={line.id} size="xs" data-check={line.id} data-state={line.state}>
            <ItemMedia variant="icon" className={TONE_INK[line.tone]}>
              <Icon aria-hidden="true" />
            </ItemMedia>
            <ItemContent>
              <ItemTitle className={cn(line.state === "skip" && "text-muted-foreground")}>
                {line.text}
              </ItemTitle>
              {/* Not ItemDescription: it puts its words on a native title, a second hint. */}
              {line.detail !== null && (
                <span className="text-xs whitespace-pre-line text-muted-foreground">
                  {line.detail}
                </span>
              )}
            </ItemContent>
          </Item>
        );
      })}
    </ItemGroup>
  );
}
