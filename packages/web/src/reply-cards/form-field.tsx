/** One field of a form card: its label, the kit's control for its kind, its hint and its error. */
import { useId } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { A2UI_LIMITS, fieldRule } from "@prismshadow/a2ui";
import type { A2uiFieldKind, A2uiFormAnswer, A2uiFormField, A2uiOption } from "@prismshadow/a2ui";
import {
  Checkbox,
  DatePicker,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  NumberInputUnit,
  RadioGroup,
  RadioGroupItem,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Switch,
  Textarea,
} from "@prismshadow/penguin-kit";
import { isSendShortcut } from "../lib/shortcuts/match";
import { currentPlatform } from "../lib/shortcuts/platform";
import { InlineText, Recommended, plainText, shortOptions, useWords } from "./card";

interface FieldProps {
  field: A2uiFormField;
  answer: A2uiFormAnswer | undefined;
  onChange: (answer: A2uiFormAnswer) => void;
  disabled: boolean;
  error: string | undefined;
}

/** What a control needs besides its field: its id and what describes it. */
interface ControlProps extends FieldProps {
  id: string;
  describedBy: string | undefined;
}

const textOf = (answer: A2uiFormAnswer | undefined) => (typeof answer === "string" ? answer : "");
const labelsOf = (answer: A2uiFormAnswer | undefined) => (Array.isArray(answer) ? answer : []);

/** Mod+Enter in a text box of several lines fills the form, as Enter does in one of a single line. */
export function submitOnModEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (!isSendShortcut(event.nativeEvent, "mod-enter", currentPlatform())) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

function TextControl({ field, answer, onChange, disabled, error, id, describedBy }: ControlProps) {
  const props = {
    id,
    disabled,
    required: field.required,
    placeholder: field.placeholder,
    value: textOf(answer),
    "aria-invalid": error !== undefined,
    "aria-describedby": describedBy,
  };
  return field.kind === "textarea" ? (
    <Textarea
      {...props}
      rows={3}
      maxLength={field.maxLength ?? A2UI_LIMITS.textareaMaxLength}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={submitOnModEnter}
    />
  ) : (
    <Input
      {...props}
      maxLength={field.maxLength ?? A2UI_LIMITS.textMaxLength}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function NumberControl({
  field,
  answer,
  onChange,
  disabled,
  error,
  id,
  describedBy,
}: ControlProps) {
  const text = textOf(answer).trim();
  return (
    <NumberInput
      value={text === "" ? null : Number(text)}
      onValueChange={(value) => onChange(value === null ? "" : String(value))}
      min={field.min}
      max={field.max}
      step={field.step}
      required={field.required}
      disabled={disabled}
      format={{ useGrouping: false, maximumFractionDigits: 20 }}
      className="max-w-60"
    >
      <NumberInputGroup>
        <NumberInputDecrement />
        <NumberInputInput
          id={id}
          placeholder={field.placeholder}
          aria-invalid={error !== undefined}
          aria-describedby={describedBy}
        />
        {field.unit !== undefined && <NumberInputUnit>{field.unit}</NumberInputUnit>}
        <NumberInputIncrement />
      </NumberInputGroup>
    </NumberInput>
  );
}

function SliderControl({ field, answer, onChange, disabled }: ControlProps) {
  const min = field.min ?? 0;
  const figure = Number.parseFloat(textOf(answer));
  const value = Number.isFinite(figure) ? figure : min;
  const shown = field.unit === undefined ? String(value) : `${value} ${field.unit}`;
  return (
    <div className="flex items-center gap-3">
      <Slider
        aria-label={plainText(field.label)}
        aria-valuetext={shown}
        value={value}
        onValueChange={(next) => onChange(String(Array.isArray(next) ? next[0] : next))}
        min={min}
        max={field.max}
        step={field.step}
        disabled={disabled}
      />
      <span aria-hidden className="min-w-10 shrink-0 text-end text-sm tabular-nums">
        {shown}
      </span>
    </div>
  );
}

function SelectControl({
  field,
  answer,
  onChange,
  disabled,
  error,
  id,
  describedBy,
}: ControlProps) {
  const words = useWords();
  const none = { value: null, label: field.placeholder ?? words.choose };
  const items = (field.options ?? []).map(({ label }) => ({
    value: label,
    label: plainText(label),
  }));
  return (
    <Select
      items={[none, ...items]}
      value={textOf(answer) === "" ? null : textOf(answer)}
      onValueChange={(value) => onChange(value ?? "")}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        className="w-full"
        aria-invalid={error !== undefined}
        aria-describedby={describedBy}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {field.required !== true && <SelectItem value={null}>{none.label}</SelectItem>}
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const DATE_MODE = { date: "single", time: "time", datetime: "datetime" } as const;

function DateControl({ field, answer, onChange, disabled, error, id, describedBy }: ControlProps) {
  return (
    <DatePicker
      id={id}
      mode={DATE_MODE[field.kind as keyof typeof DATE_MODE]}
      value={textOf(answer)}
      onValueChange={onChange}
      required={field.required}
      disabled={disabled}
      placeholder={field.placeholder}
      aria-invalid={error !== undefined}
      aria-describedby={describedBy}
      className="w-full"
    />
  );
}

/** An answer beside its mark, with what it means under it. */
function OptionField({
  option,
  id,
  children,
}: {
  option: A2uiOption;
  id: string;
  children: ReactElement;
}) {
  return (
    <Field orientation="horizontal">
      {children}
      <FieldContent>
        <FieldLabel htmlFor={id} className="font-normal">
          <InlineText text={option.label} />
          <Recommended option={option} />
        </FieldLabel>
        {option.description !== undefined && (
          <FieldDescription>
            <InlineText text={option.description} />
          </FieldDescription>
        )}
      </FieldContent>
    </Field>
  );
}

/** One of a few: a segmented control while the answers are short, else the kit's radio group. */
function SingleControl({
  field,
  answer,
  onChange,
  disabled,
  error,
  id,
  describedBy,
}: ControlProps) {
  const options = field.options ?? [];
  const props = {
    value: textOf(answer),
    onValueChange: (value: unknown) => onChange(String(value)),
    disabled,
    "aria-labelledby": `${id}-label`,
    "aria-describedby": describedBy,
  };
  if (shortOptions(options, 4, 12) && options.every((option) => option.recommended !== true)) {
    return (
      <Segmented {...props} className="self-start">
        {options.map((option) => (
          <SegmentedItem key={option.label} value={option.label}>
            {plainText(option.label)}
          </SegmentedItem>
        ))}
      </Segmented>
    );
  }
  return (
    <RadioGroup {...props}>
      {options.map((option, i) => (
        <OptionField key={option.label} option={option} id={`${id}-${i}`}>
          <RadioGroupItem
            id={`${id}-${i}`}
            value={option.label}
            aria-invalid={error !== undefined}
          />
        </OptionField>
      ))}
    </RadioGroup>
  );
}

function MultipleControl({ field, answer, onChange, disabled, error, id }: ControlProps) {
  const options = field.options ?? [];
  const picked = labelsOf(answer);
  return (
    <div
      className={
        shortOptions(options, 5, 16) ? "flex flex-wrap gap-x-4 gap-y-2" : "flex flex-col gap-3"
      }
    >
      {options.map((option, i) => (
        <div key={option.label}>
          <OptionField option={option} id={`${id}-${i}`}>
            <Checkbox
              id={`${id}-${i}`}
              checked={picked.includes(option.label)}
              onCheckedChange={(on) =>
                onChange(
                  options
                    .map(({ label }) => label)
                    .filter((label) => (label === option.label ? on : picked.includes(label))),
                )
              }
              disabled={disabled}
              aria-invalid={error !== undefined}
            />
          </OptionField>
        </div>
      ))}
    </div>
  );
}

const CONTROLS: Readonly<
  Record<Exclude<A2uiFieldKind, "switch">, (props: ControlProps) => ReactElement>
> = {
  text: TextControl,
  textarea: TextControl,
  number: NumberControl,
  slider: SliderControl,
  single: SingleControl,
  multiple: MultipleControl,
  select: SelectControl,
  date: DateControl,
  time: DateControl,
  datetime: DateControl,
};

/** The kinds whose control is several inputs: the label names the group, not one of them. */
const GROUPS: ReadonlySet<A2uiFieldKind> = new Set(["single", "multiple"]);

export function FormField(props: FieldProps) {
  const { field, answer, onChange, disabled, error } = props;
  const id = useId();
  const words = useWords();
  // What a number may be is in sight before anyone breaks it.
  const rule = field.kind === "number" ? fieldRule(field) : undefined;
  const range = rule !== undefined && field.unit !== undefined ? `${rule} ${field.unit}` : rule;
  const hint =
    [field.hint, range].filter(Boolean).join(words.lang === "zh" ? "，" : ", ") || undefined;
  const notes = (
    <>
      {hint !== undefined && error === undefined && (
        <FieldDescription id={`${id}-hint`}>
          <InlineText text={hint} />
        </FieldDescription>
      )}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </>
  );
  const describedBy =
    error !== undefined ? `${id}-error` : hint !== undefined ? `${id}-hint` : undefined;
  const label = <InlineText text={field.label} />;
  if (field.kind === "switch") {
    return (
      <Field orientation="horizontal" data-form-field data-disabled={disabled}>
        <FieldContent>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          {notes}
        </FieldContent>
        <Switch
          id={id}
          checked={answer === true}
          onCheckedChange={onChange}
          disabled={disabled}
          aria-describedby={describedBy}
        />
      </Field>
    );
  }
  const Control = CONTROLS[field.kind];
  const control = <Control {...props} id={id} describedBy={describedBy} />;
  // What starts with an answer, as a slider always does, isn't called optional: it is filled in.
  const optional =
    field.required !== true && field.kind !== "slider" && field.default === undefined;
  if (GROUPS.has(field.kind)) {
    return (
      <FieldSet data-form-field disabled={disabled} className="gap-2">
        <FieldLegend variant="label" id={`${id}-label`} optional={optional}>
          {label}
        </FieldLegend>
        {control}
        {notes}
      </FieldSet>
    );
  }
  return (
    <Field data-form-field data-invalid={error !== undefined} data-disabled={disabled}>
      <FieldLabel htmlFor={id} optional={optional}>
        {label}
      </FieldLabel>
      {control}
      {notes}
    </Field>
  );
}
