/** A procedure: the kit's vertical Stepper, every step still to do, a warning before its step. */
import type { A2uiStep, A2uiSteps } from "@prismshadow/a2ui";
import {
  CardContent,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  useHighlightedCode,
} from "@prismshadow/penguin-kit";
import { InlineText, Notice, ReplyCard } from "./card";

function StepCode({ code, lang }: { code: string; lang: string }) {
  const lines = useHighlightedCode(code, lang);
  return (
    <CodeBlock size="sm">
      <CodeBlockActions>
        <CodeBlockCopyButton value={code} />
      </CodeBlockActions>
      <CodeBlockContent>
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function Step({ step }: { step: A2uiStep }) {
  return (
    <StepperContent className="flex-1 gap-2 text-sm leading-5">
      {step.warning !== undefined && <Notice tone="warning" text={step.warning} />}
      {step.caution !== undefined && <Notice tone="caution" text={step.caution} />}
      <div className="wrap-break-word">
        <InlineText text={step.text} />
      </div>
      {step.code !== undefined && <StepCode code={step.code} lang={step.lang ?? "text"} />}
      {step.note !== undefined && <Notice tone="note" text={step.note} />}
    </StepperContent>
  );
}

export function StepsCard({ spec }: { spec: A2uiSteps }) {
  return (
    <ReplyCard kind="steps" title={spec.title !== undefined && <InlineText text={spec.title} />}>
      <CardContent>
        {/* No step is the current one: the reader, not the reply, knows where they are. */}
        <Stepper value={-1} orientation="vertical">
          {spec.steps.map((step, i) => (
            <StepperItem key={i}>
              <StepperIndicator />
              <Step step={step} />
            </StepperItem>
          ))}
        </Stepper>
      </CardContent>
    </ReplyCard>
  );
}
