/** A procedure: the kit's vertical Stepper, every step still to do, a warning before its step. */
import type { A2uiStep, A2uiSteps } from "@prismshadow/a2ui";
import {
  CardContent,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  StatusIcon,
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  useHighlightedCode,
} from "@prismshadow/penguin-kit";
import { InlineText, plainText, ReplyCard, TONES, useWords, type Tone } from "./card";

/** What a step warns of or explains, on a line of its own: the tone's icon, then the words. */
function Remark({ tone, text }: { tone: Tone; text: string }) {
  const words = useWords();
  return (
    <div role="note" data-tone={tone} className="flex items-start gap-2 text-sm leading-5">
      <span className="flex h-5 shrink-0 items-center">
        <StatusIcon status={TONES[tone].status} glyph={TONES[tone].icon} />
      </span>
      <span className={tone === "note" ? "min-w-0 text-muted-foreground" : "min-w-0"}>
        <span className="sr-only">{words[tone]}: </span>
        <InlineText text={text} />
      </span>
    </div>
  );
}

/** The command as code stands elsewhere in a reply: its copy button is always in sight. */
function StepCode({ code, lang }: { code: string; lang: string }) {
  const lines = useHighlightedCode(code, lang);
  return (
    <CodeBlock size="sm">
      <CodeBlockHeader>
        <CodeBlockTitle>{lang}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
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
      {step.warning !== undefined && <Remark tone="warning" text={step.warning} />}
      {step.caution !== undefined && <Remark tone="caution" text={step.caution} />}
      <div className="wrap-break-word">
        <InlineText text={step.text} />
      </div>
      {step.code !== undefined && <StepCode code={step.code} lang={step.lang ?? "text"} />}
      {step.note !== undefined && <Remark tone="note" text={step.note} />}
    </StepperContent>
  );
}

export function StepsCard({ spec }: { spec: A2uiSteps }) {
  const words = useWords();
  return (
    <ReplyCard
      kind="steps"
      label={spec.title === undefined ? words.steps : plainText(spec.title)}
      title={spec.title !== undefined && <InlineText text={spec.title} />}
    >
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
