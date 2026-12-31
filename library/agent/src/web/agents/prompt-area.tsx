import { useId, useRef } from "react";
import { Button, Field, FieldDescription, FieldLabel, Textarea } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { Tip } from "./kit-parts";

/**
 * A prompt text: its label (and "?"), a mono box, under it the placeholders it may hold as chips
 * that insert at the caret, and its hint.
 */
export function PromptArea({
  label,
  info,
  hint,
  tokens,
  rows,
  value,
  onChange,
  readOnly = false,
  disabled = false,
}: {
  label: string;
  info?: string;
  hint?: string;
  tokens?: readonly string[];
  rows: number;
  value: string;
  onChange: (value: string) => void;
  /** For a reader who may not write it: the text stays selectable, the chips go. */
  readOnly?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  /** At the caret (the end when the box never had one), undoable where the browser allows. */
  const insert = (token: string) => {
    const el = box.current;
    if (el) {
      el.focus();
      // execCommand is deprecated but still the only way to keep the textarea's native undo stack.
      if (document.execCommand?.("insertText", false, token)) return;
    }
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    onChange(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };
  return (
    <Field>
      <FieldLabel htmlFor={id} info={info}>
        {label}
      </FieldLabel>
      <Textarea
        ref={box}
        id={id}
        rows={rows}
        readOnly={readOnly}
        disabled={disabled}
        variant="code"
        value={value}
        {...(hint !== undefined ? { "aria-describedby": `${id}-hint` } : {})}
        onChange={(e) => onChange(e.target.value)}
      />
      {tokens !== undefined && !readOnly && (
        <div
          role="group"
          aria-label={`${label} ${S.agent.placeholderChips}`}
          className="flex flex-wrap gap-1.5"
        >
          {tokens.map((token) => (
            <Tip key={token} label={S.agent.insertPlaceholderHere}>
              <Button
                variant="outline"
                size="xs"
                className="font-mono"
                disabled={disabled}
                onClick={() => insert(token)}
              >
                {token}
              </Button>
            </Tip>
          ))}
        </div>
      )}
      {hint !== undefined && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
    </Field>
  );
}
