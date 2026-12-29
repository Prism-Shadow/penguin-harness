/**
 * Goal mode in the message box: whether it is on, its token budget, and the budget's editor in the
 * goal's chip. The budget in force is always valid: an invalid edit stays in the open editor.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useCloseWithPage,
} from "@prismshadow/penguin-kit";
import { S, humanizeTokens } from "@prismshadow/penguin-web/internal";

import type { DraftGoal } from "../draft-cache";
import { UNLIMITED_BUDGET, parseBudgetInput } from "../goal-use";

export interface GoalBudget {
  on: boolean;
  /** The budget as typed, "" for none. */
  text: string;
  /** The budget to send; null while goal mode is off. */
  value: number | null;
  /** The editor is open on a budget that can't be read: nothing is sent past it. */
  invalid: boolean;
  /** Turns goal mode on, without a budget, or off. */
  toggle: (on: boolean) => void;
  /** Turns it off and keeps the budget for the next time. */
  leave: () => void;
  /** The goal goes out: an emptied budget is not brought back any more. */
  settle: () => void;
  /** The button in the goal's chip, with the editor it opens. */
  picker: ReactNode;
}

export function useGoalBudget(
  initial: { on: boolean; text: string },
  onChange: ((goal: DraftGoal | undefined) => void) | undefined,
  textareaRef: RefObject<HTMLTextAreaElement | null>,
): GoalBudget {
  const [on, setOn] = useState(initial.on);
  const [text, setText] = useState(initial.text);
  useEffect(() => {
    onChange?.(!on ? undefined : text === "" ? true : { budget: text });
  }, [onChange, on, text]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [showError, setShowError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const value = on ? parseBudgetInput(text) : null;
  const summary =
    value !== null && value !== UNLIMITED_BUDGET
      ? S.chat.goalBudgetValue(humanizeTokens(value))
      : S.chat.goalBudgetUnlimited;

  // A press beside the open field saves it as it goes down. The button keeps its old words until
  // the press is over: longer ones would move what is under the pointer.
  const [heldSummary, setHeldSummary] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const hold = ({ pointerType }: PointerEvent) => {
      setHeldSummary(summary);
      const press = new AbortController();
      const release = () => {
        press.abort();
        // The click follows the release at once, and a finger's a moment later.
        window.setTimeout(() => setHeldSummary(null), pointerType === "touch" ? 350 : 0);
      };
      const once = { capture: true, signal: press.signal };
      window.addEventListener("pointerup", release, once);
      window.addEventListener("pointercancel", release, once);
    };
    window.addEventListener("pointerdown", hold, true);
    return () => window.removeEventListener("pointerdown", hold, true);
  }, [open, summary]);

  // The budget that a press beside the emptied field took away, until the next press or key: when
  // that same press leaves the page, the budget stands again.
  const emptied = useRef<string | null>(null);
  useCloseWithPage(
    () => emptied.current !== null,
    () => {
      const budget = emptied.current ?? "";
      emptied.current = null;
      setText(budget);
      // The page can be gone before it renders this.
      onChange?.({ budget });
    },
  );
  const rememberEmptied = () => {
    if (draft.trim() !== "" || text === "") return;
    emptied.current = text;
    const forget = () => {
      emptied.current = null;
      window.removeEventListener("pointerdown", forget, true);
      window.removeEventListener("keydown", forget, true);
    };
    window.addEventListener("pointerdown", forget, true);
    window.addEventListener("keydown", forget, true);
  };

  const close = () => {
    setShowError(false);
    setOpen(false);
  };
  /** Takes over a valid edit; an invalid one keeps the editor open, with the keyboard in it. */
  const commit = (byHand: boolean) => {
    if (parseBudgetInput(draft) === null) {
      setShowError(true);
      if (byHand) inputRef.current?.focus();
      // The press that came beside it takes the focus first.
      else requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    setText(draft.trim());
    close();
    if (byHand) textareaRef.current?.focus();
  };

  const picker = on ? (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (next) {
          setDraft(text);
          setShowError(false);
          setOpen(true);
          return;
        }
        // "imperative-action": the kit closes it because the page is left, which saves nothing.
        if (details.reason === "imperative-action") return close();
        if (details.reason === "escape-key") {
          close();
          textareaRef.current?.focus();
          return;
        }
        // The command palette lies over the page: a press in it is none beside the field.
        const target = details.event?.target;
        if (target instanceof Element && target.closest('[data-slot="dialog-content"]')) return;
        rememberEmptied();
        commit(false);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            shape="pill"
            aria-label={summary}
            className="min-w-0 text-muted-foreground hover:text-foreground"
          />
        }
      >
        <span className="truncate">{heldSummary ?? summary}</span>
        <ChevronDownIcon className="size-3" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-64">
        <Field data-invalid={showError || undefined}>
          <FieldLabel htmlFor="goal-budget-input">{S.chat.goalBudgetLabel}</FieldLabel>
          <div className="flex items-center gap-1.5">
            <Input
              ref={inputRef}
              id="goal-budget-input"
              autoFocus
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (parseBudgetInput(e.target.value) !== null) setShowError(false);
              }}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                e.stopPropagation();
                commit(true);
              }}
              placeholder={S.chat.goalBudgetPlaceholder}
              aria-invalid={showError}
              aria-describedby="goal-budget-hint"
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
            />
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    aria-label={S.chat.goalBudgetSave}
                    onClick={() => commit(true)}
                  />
                }
              >
                <CheckIcon />
              </TooltipTrigger>
              <TooltipContent>{S.chat.goalBudgetSave}</TooltipContent>
            </Tooltip>
          </div>
          {showError ? (
            <FieldError id="goal-budget-hint">{S.chat.goalBudgetInvalid}</FieldError>
          ) : (
            <FieldDescription id="goal-budget-hint">{S.chat.goalBudgetHint}</FieldDescription>
          )}
        </Field>
      </PopoverContent>
    </Popover>
  ) : null;

  return {
    on,
    text,
    value,
    invalid: open && parseBudgetInput(draft) === null,
    toggle: (next) => {
      emptied.current = null;
      setOn(next);
      setOpen(false);
      setDraft("");
      if (next) setText("");
    },
    leave: () => setOn(false),
    settle: () => void (emptied.current = null),
    picker,
  };
}
