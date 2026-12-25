/** A callout: the kit's Alert in the tone the model named, read as a note rather than an alarm. */
import type { A2uiCallout } from "@prismshadow/a2ui";
import { Alert, AlertDescription, AlertTitle } from "@prismshadow/penguin-kit";
import { InlineText, TONES, useWords } from "./card";

export function CalloutCard({ spec }: { spec: A2uiCallout }) {
  const words = useWords();
  const { variant, icon: Icon } = TONES[spec.tone];
  return (
    <Alert role="note" variant={variant} data-a2ui="callout" className="my-3">
      <Icon aria-hidden />
      <AlertTitle>
        <InlineText text={spec.title ?? words[spec.tone]} />
      </AlertTitle>
      <AlertDescription>
        <InlineText text={spec.text} />
      </AlertDescription>
    </Alert>
  );
}
