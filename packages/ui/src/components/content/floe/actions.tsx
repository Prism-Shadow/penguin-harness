/** Buttons: they change the reply's state, or put text in the composer. Nothing here sends. */
import { formText, missingAnswers } from "@prismshadow/floe";
import type { FloeButtonProps, FloeElement, FloeFormProps } from "@prismshadow/floe";
import type { ReactNode } from "react";
import { Button } from "../../actions/button/button";
import { FloeFormContext } from "./controls";
import { useFloeHost, useFloeStrings } from "./host";
import { Plate } from "./plate";
import { useFloeScope } from "./scope";

export function FloeButton({
  label,
  set,
  send,
  anytime = false,
  quiet = false,
  spent = false,
}: FloeButtonProps & {
  /** Beside a button that matters more: no box until it is pointed at. */
  quiet?: boolean;
  /** What it asks for has been done: closed for good. */
  spent?: boolean;
}) {
  const { change } = useFloeScope();
  const { fill, fillAnytime, interactive } = useFloeHost();
  const put = interactive ? fill : anytime ? fillAnytime : undefined;
  return (
    <Button
      size="sm"
      variant={quiet ? "ghost" : "secondary"}
      disabled={spent || (send !== undefined && put === undefined)}
      onClick={() => {
        if (set !== undefined) change(set);
        if (send !== undefined) put?.(send);
      }}
    >
      {label}
    </Button>
  );
}

export function FloeForm({
  node,
  title,
  submit,
  busy,
  children,
}: FloeFormProps & { node: FloeElement; busy: boolean; children?: ReactNode }) {
  const t = useFloeStrings();
  const { scope } = useFloeScope();
  const { fill, interactive, lang } = useFloeHost();
  const missing = missingAnswers(node, scope).length;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (interactive && missing === 0 && !busy) fill(formText(node, scope, lang));
      }}
    >
      <Plate
        kind="Form"
        {...(title !== undefined ? { title } : {})}
        busy={busy}
        foot={
          <>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!interactive || missing > 0 || busy}
            >
              {submit ?? t.submit}
            </Button>
            {interactive && missing > 0 && !busy && <span>{t.missing(missing)}</span>}
          </>
        }
      >
        <FloeFormContext.Provider value={true}>{children}</FloeFormContext.Provider>
      </Plate>
    </form>
  );
}
