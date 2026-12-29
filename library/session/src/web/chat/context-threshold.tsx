/** The compaction threshold in the context panel: its menu, and the dialog that confirms a pick. */
import { useId, useRef, useState } from "react";
import { ChevronDownIcon } from "lucide-react";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Spinner,
} from "@prismshadow/penguin-kit";
import {
  S,
  humanizeTokens,
  thresholdCappedByWindow,
  thresholdChoices,
} from "@prismshadow/penguin-web/internal";

/** The threshold in force, and round sizes to propose; "Other…" proposes the same one, to be edited. */
export function ThresholdMenu({
  inForce,
  contextWindow,
  onPropose,
}: {
  inForce: number;
  contextWindow: number | undefined;
  onPropose: (tokens: number) => void;
}) {
  const { values, max } = thresholdChoices(inForce, contextWindow);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="font-normal tabular-nums"
            aria-label={`${S.chat.contextThreshold} ${humanizeTokens(inForce)}`}
          />
        }
      >
        {humanizeTokens(inForce)}
        <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuRadioGroup
          value={inForce}
          onValueChange={(v) => {
            // The size in force again is no change to confirm.
            if (v !== inForce) onPropose(v as number);
          }}
        >
          {values.map((n) => (
            <DropdownMenuRadioItem key={n} value={n} closeOnClick className="tabular-nums">
              {humanizeTokens(n)}{" "}
              {n === max && (
                <span className="ms-2 text-xs text-muted-foreground">
                  {S.chat.contextThresholdMax}
                </span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onPropose(inForce)}>
          {S.chat.contextThresholdOther}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * What a pick would change, with the number still open to edits. One above the model's window is
 * taken, for a roomier model later, and the hint says what the window makes of it.
 */
export function ThresholdDialog({
  agentName,
  current,
  proposed,
  contextWindow,
  busy,
  onClose,
  onConfirm,
}: {
  agentName: string;
  current: number;
  proposed: number;
  contextWindow: number | undefined;
  busy: boolean;
  onClose: () => void;
  onConfirm: (tokens: number) => void;
}) {
  const [text, setText] = useState(String(proposed));
  const trimmed = text.trim();
  const tokens = /^\d+$/.test(trimmed) ? Number(trimmed) : 0;
  const valid = tokens > 0;
  const capped = valid ? thresholdCappedByWindow(tokens, contextWindow) : null;
  // Checked on Save; after the first press, as the number changes.
  const [submitted, setSubmitted] = useState(false);
  const invalid = submitted && !valid;
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        // A write in flight finishes before the dialog can go: its result lands here.
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <form
          noValidate
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            setSubmitted(true);
            if (!valid) return inputRef.current?.focus();
            onConfirm(tokens);
          }}
        >
          <DialogHeader>
            <DialogTitle>{S.chat.contextThresholdTitle}</DialogTitle>
            <DialogDescription>
              {S.chat.contextThresholdBody(agentName, humanizeTokens(current))}
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={invalid || undefined}>
            <FieldLabel htmlFor={fieldId}>{S.chat.contextThresholdField}</FieldLabel>
            <Input
              ref={inputRef}
              id={fieldId}
              type="text"
              inputMode="numeric"
              autoFocus
              required
              aria-invalid={invalid || undefined}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {invalid ? (
              <FieldError>{S.chat.contextThresholdInvalid}</FieldError>
            ) : capped !== null ? (
              <FieldDescription>
                {S.chat.contextThresholdCapped(humanizeTokens(capped))}
              </FieldDescription>
            ) : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              {S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
