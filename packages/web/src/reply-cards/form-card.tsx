/**
 * A form: a few questions answered together. Its button stays pressable, as every form of the app:
 * a press fills the message box, or puts the errors under their fields and goes to the first.
 * Answers in progress are kept as a draft; an answered form shows the answers and takes no more.
 */
import { useCallback, useId, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { fieldProblem, formFillText, parseFormFill } from "@prismshadow/a2ui";
import type { A2uiForm } from "@prismshadow/a2ui";
import { Button, CardContent, CardFooter, FieldGroup } from "@prismshadow/penguin-kit";
import { useA2uiActions } from "./actions";
import { InlineText, ReplyCard, useWords } from "./card";
import { useA2uiDraft } from "./draft";
import {
  answeredState,
  draftAnswers,
  fieldAnswered,
  filledAnswers,
  restoreAnswers,
} from "./form-answers";
import type { A2uiFormState } from "./form-answers";
import { FormField } from "./form-field";

export function FormCard({ spec }: { spec: A2uiForm }) {
  const { interactive, answeredWith, fill, lang } = useA2uiActions();
  const words = useWords();
  const titleId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [checked, setChecked] = useState(false);
  const persist = useCallback((answers: A2uiFormState) => draftAnswers(spec, answers), [spec]);
  const [answers, setAnswers] = useA2uiDraft<A2uiFormState>(
    (saved) => restoreAnswers(spec, saved),
    persist,
  );
  const answered = useMemo(() => {
    if (interactive || answeredWith === undefined) return null;
    const recovered = parseFormFill(spec, answeredWith);
    return recovered === null ? null : answeredState(spec, recovered);
  }, [spec, interactive, answeredWith]);
  const shown = answered ?? answers;
  const empty = !spec.fields.some((field) => fieldAnswered(shown[field.id]));

  const errorOf = (index: number): string | undefined => {
    const field = spec.fields[index]!;
    const problem = fieldProblem(field, shown[field.id]);
    if (problem === null) return empty && index === 0 ? words.fillOne : undefined;
    return problem.code === "empty"
      ? words.fillThis
      : (problem.rule ?? field.hint ?? words.invalid);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!interactive) return;
    const wrong = spec.fields.findIndex((_, i) => errorOf(i) !== undefined);
    if (wrong < 0) {
      setChecked(false);
      fill(formFillText(spec, filledAnswers(spec, answers), lang));
      return;
    }
    setChecked(true);
    form.current
      ?.querySelectorAll<HTMLElement>("[data-form-field]")
      [wrong]?.querySelector<HTMLElement>(
        "input:not([type=hidden]):not([aria-hidden=true]), textarea, button, [tabindex='0']",
      )
      ?.focus();
  };

  return (
    <ReplyCard
      kind="form"
      titleId={titleId}
      title={spec.title === undefined ? undefined : <InlineText text={spec.title} />}
      {...(spec.title === undefined ? { label: words.form } : {})}
    >
      <form ref={form} noValidate onSubmit={submit} className="contents">
        <CardContent>
          <FieldGroup className="gap-4">
            {spec.fields.map((field, i) => (
              <FormField
                key={field.id}
                field={field}
                answer={shown[field.id]}
                onChange={(answer) => setAnswers((current) => ({ ...current, [field.id]: answer }))}
                disabled={!interactive}
                error={checked && interactive ? errorOf(i) : undefined}
              />
            ))}
          </FieldGroup>
        </CardContent>
        {interactive && (
          <CardFooter>
            <Button size="sm" type="submit">
              {spec.submitLabel ?? words.fill}
            </Button>
          </CardFooter>
        )}
      </form>
    </ReplyCard>
  );
}
