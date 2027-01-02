/**
 * Embeddable "Create with AI" prompt panel, clickable examples grid, and folded prompt preview.
 * Pure declarative UI: carries no domain state, router, or session bridge dependency.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { CopyButton } from "../copy-button/copy-button";
import { Select } from "../../forms/select/select";
import { Textarea } from "../../forms/input/input";
import { HelpFold } from "../../overlays/info-popover/help-fold";
import { composeAiPrompt } from "./ai-create-prompt";

export interface AiExample {
  key: string;
  label: string;
  /** One muted line under the label. */
  description?: string;
  /** Replaces the draft when the example is clicked. */
  prompt: string;
}

export interface AiCreateOption {
  id: string;
  label: string;
}

export interface AiCreateLabels {
  placeholder?: string;
  promptLabel?: string;
  examplesTitle?: string;
  fullPromptTitle?: string;
  copyPromptLabel?: string;
  chooseOptionLabel?: string;
  emptyOptionsText?: string;
  byOption?: (label: string) => string;
  cancelLabel?: string;
  submitLabel?: string;
}

export interface AiCreatePanelProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Rendered above everything else — a HelpFold or a short lead. */
  intro?: ReactNode;
  examples: AiExample[];
  /** Fixed instruction tail joined after the draft (`composeAiPrompt`) and previewed in the fold. */
  tail?: string;
  options?: readonly AiCreateOption[];
  selectedOptionId?: string | null;
  onOptionChange?: (optionId: string) => void;
  /** Offer a picker beside the lead line instead of a fixed option; needs `onOptionChange`. */
  allowOptionChoice?: boolean;
  /** Replaces the lead line; `null` renders no lead line at all. */
  byLine?: string | null;
  disabled?: boolean;
  labels?: AiCreateLabels;
}

const MIN_ROWS = 6;

export function PromptFold({
  text,
  title = "Full prompt",
  copyLabel = "Copy prompt",
}: {
  text: string;
  title?: string;
  copyLabel?: string;
}) {
  return (
    <HelpFold title={title} flush>
      <div className="relative">
        <pre className="max-h-48 overflow-auto rounded-md border border-border bg-surface-2 p-2 pr-8 font-sans text-xs leading-relaxed whitespace-pre-wrap text-fg-secondary">
          {text}
        </pre>
        <div className="absolute top-1.5 right-1.5">
          <CopyButton text={text} label={copyLabel} />
        </div>
      </div>
    </HelpFold>
  );
}

const exampleClass =
  "min-w-0 rounded-md border px-2.5 py-1.5 text-left transition-colors duration-150 " +
  "disabled:cursor-not-allowed disabled:opacity-60";
const exampleIdleClass = "border-border hover:bg-surface-2";
const exampleSelectedClass = "border-fg bg-surface-2";

export function AiExamples({
  examples,
  value,
  onChange,
  disabled,
  title = "Examples",
}: Pick<AiCreatePanelProps, "examples" | "value" | "onChange" | "disabled"> & {
  title?: string;
}) {
  if (examples.length === 0) return null;
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-fg-muted">{title}</div>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {examples.map((ex) => {
          const selected = value === ex.prompt;
          return (
            <button
              key={ex.key}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              onClick={() => onChange(ex.prompt)}
              className={`${exampleClass} ${selected ? exampleSelectedClass : exampleIdleClass}`}
            >
              <div className="truncate text-xs font-medium text-fg">{ex.label}</div>
              {ex.description !== undefined && (
                <div className="truncate text-xs text-fg-muted">{ex.description}</div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AiCreatePanel({
  value,
  onChange,
  placeholder,
  intro,
  examples,
  tail,
  options = [],
  selectedOptionId = null,
  onOptionChange,
  allowOptionChoice,
  byLine,
  disabled,
  labels,
}: AiCreatePanelProps) {
  const chosen = options.find((o) => o.id === selectedOptionId) ?? null;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [value]);
  const fullPrompt = tail !== undefined && tail.trim() !== "" ? composeAiPrompt(value, tail) : null;
  const picker = allowOptionChoice && onOptionChange !== undefined && options.length > 0;

  return (
    <div className="space-y-3">
      {intro !== undefined && <div className="text-xs text-fg-muted">{intro}</div>}

      <div className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
        {byLine !== undefined ? (
          byLine !== null && <span>{byLine}</span>
        ) : chosen !== null ? (
          <span>{labels?.byOption ? labels.byOption(chosen.label) : chosen.label}</span>
        ) : options.length === 0 && labels?.emptyOptionsText ? (
          <span className="text-tone-attention-fg">{labels.emptyOptionsText}</span>
        ) : null}
        {picker && (
          <div className="ml-auto w-44">
            <Select
              size="sm"
              aria-label={labels?.chooseOptionLabel ?? "Choose"}
              value={selectedOptionId ?? ""}
              disabled={disabled}
              onChange={(e) => onOptionChange(e.target.value)}
            >
              {options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      <Textarea
        ref={textareaRef}
        rows={MIN_ROWS}
        size="sm"
        value={value}
        placeholder={placeholder ?? labels?.placeholder}
        aria-label={labels?.promptLabel ?? "Prompt"}
        disabled={disabled}
        className="max-h-[40vh] resize-none"
        onChange={(e) => onChange(e.target.value)}
      />

      <AiExamples
        examples={examples}
        value={value}
        onChange={onChange}
        disabled={disabled}
        title={labels?.examplesTitle}
      />

      {fullPrompt !== null && (
        <PromptFold
          text={fullPrompt}
          title={labels?.fullPromptTitle}
          copyLabel={labels?.copyPromptLabel}
        />
      )}
    </div>
  );
}
