/**
 * The controls a reply may carry, each the package's own form control on the reply's state: its
 * value is what the state holds, and a change writes the state and nothing else.
 *
 * Outside a `Form` a control is a tool the reader plays with (a slider that recomputes a total),
 * so it always works, in an old reply too. In a `Form` it is an answer, and answers are open only
 * while the reply is the open question; so is a `Choice` that fills the composer.
 */
import { createContext, useContext, useId, useState } from "react";
import type { ReactElement } from "react";
import { formatFigure } from "@prismshadow/floe";
import type {
  FloeChoiceProps,
  FloeControl,
  FloeInputProps,
  FloeOption,
  FloeSelectProps,
  FloeSliderProps,
  FloeToggleProps,
  FloeValue,
} from "@prismshadow/floe";
import { Checkbox } from "../../forms/checkbox/checkbox";
import { ChoiceGroup } from "../../forms/choice-group/choice-group";
import { DateField } from "../../forms/date-time/date-field";
import { TimeField } from "../../forms/date-time/time-field";
import { FieldHint, FieldLabel, FieldLegend } from "../../forms/field/field";
import { Input, Textarea } from "../../forms/input/input";
import { NumberInput } from "../../forms/number-input/number-input";
import { RadioGroup } from "../../forms/radio/radio";
import { Segmented } from "../../forms/segmented/segmented";
import { Select } from "../../forms/select/select";
import { Slider } from "../../forms/slider/slider";
import { Switch } from "../../forms/switch/switch";
import { displayWidth } from "../display-width";
import { submitOnModEnter } from "../submit-on-mod-enter";
import { useFloeHost, useFloeStrings } from "./host";
import { useFloeScope } from "./scope";

/** The controls below are answers of a form. */
export const FloeFormContext = createContext(false);

function useControl(props: FloeControl): {
  value: FloeValue | undefined;
  set: (value: FloeValue) => void;
  disabled: boolean;
  /** The control stands in a form, which sends its answers itself. */
  inForm: boolean;
} {
  const { scope, change } = useFloeScope();
  const { interactive } = useFloeHost();
  const inForm = useContext(FloeFormContext);
  return {
    value: scope.get(props.bind),
    set: (value) => change({ [props.bind]: value }),
    disabled: inForm && !interactive,
    inForm,
  };
}

export function FloeSlider(props: FloeSliderProps): ReactElement {
  const { lang } = useFloeHost();
  const { value, set, disabled } = useControl(props);
  const { label, hint, min, max, step, required } = props;
  return (
    <Slider
      {...(label !== undefined ? { label } : {})}
      {...(hint !== undefined ? { hint } : {})}
      value={typeof value === "number" ? value : min}
      onChange={set}
      min={min}
      max={max}
      step={step}
      format={(v) => formatFigure(v, props, lang)}
      required={required}
      disabled={disabled}
    />
  );
}

export function FloeToggle(props: FloeToggleProps): ReactElement {
  const { value, set, disabled } = useControl(props);
  const id = useId();
  const hintId = useId();
  const { label, hint, required } = props;
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        {label !== undefined && (
          <FieldLabel htmlFor={id} required={required} block={false}>
            {label}
          </FieldLabel>
        )}
        {hint !== undefined && (
          <FieldHint>
            <span id={hintId}>{hint}</span>
          </FieldHint>
        )}
      </div>
      <Switch
        id={id}
        checked={value === true}
        onChange={set}
        disabled={disabled}
        aria-describedby={hint !== undefined ? hintId : undefined}
      />
    </div>
  );
}

export function FloeSelect(props: FloeSelectProps): ReactElement {
  const t = useFloeStrings();
  const { value, set, disabled } = useControl(props);
  const { label, hint, options, placeholder, required } = props;
  const at = options.findIndex((option) => option.value === value);
  return (
    <Select
      {...(label !== undefined ? { label } : { "aria-label": placeholder ?? t.choose })}
      {...(hint !== undefined ? { hint } : {})}
      required={required}
      value={at < 0 ? "" : String(at)}
      onChange={(event) => {
        const option = options[Number(event.target.value)];
        if (event.target.value !== "" && option !== undefined) set(option.value);
      }}
      size="sm"
      disabled={disabled}
    >
      {at < 0 && (
        <option value="">
          <span className="text-fg-subtle">{placeholder ?? t.choose}</span>
        </option>
      )}
      {options.map((option, i) => (
        <option key={i} value={String(i)}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

const plain = (options: readonly FloeOption[]) =>
  options.every((option) => option.description === undefined);

const widthOf = (options: readonly FloeOption[]) =>
  options.reduce((sum, option) => sum + displayWidth(option.label), 0);

/** A few short options fit one row as segments, on a phone too; the rest is a list. */
export function asSegments(options: readonly FloeOption[]): boolean {
  return options.length >= 2 && options.length <= 4 && plain(options) && widthOf(options) <= 32;
}

export function FloeChoice(props: FloeChoiceProps): ReactElement {
  const { fill, interactive, lang } = useFloeHost();
  const { value, set, disabled: closed, inForm } = useControl(props);
  const { label, hint, options, multiple, required } = props;
  const send = props.send && !inForm;
  const disabled = closed || (send && !interactive);
  const pickedValues = Array.isArray(value) ? value : value === undefined ? [] : [value];
  const picked = options.flatMap((option, i) =>
    pickedValues.includes(option.value) ? [String(i)] : [],
  );
  const pick = (key: string) => {
    const option = options[Number(key)];
    if (option === undefined) return;
    set(option.value);
    if (send) fill(option.label);
  };
  const pickMany = (keys: readonly string[]) => {
    const chosen = options.filter((_, i) => keys.includes(String(i)));
    set(chosen.map((option) => option.value));
    if (send) fill(chosen.map((option) => option.label).join(lang === "zh" ? "、" : ", "));
  };

  const legend = label !== undefined && <FieldLegend required={required}>{label}</FieldLegend>;
  const note = hint !== undefined && <FieldHint>{hint}</FieldHint>;
  if (multiple) {
    return (
      <fieldset disabled={disabled} className="min-w-0">
        {legend}
        {plain(options) ? (
          <ChoiceGroup
            shape="chip"
            size="sm"
            multiple
            {...(label !== undefined ? { "aria-label": label } : {})}
            options={options.map((option, i) => ({ value: String(i), label: option.label }))}
            value={picked}
            onChange={pickMany}
            disabled={disabled}
          />
        ) : (
          <div className="flex flex-col gap-2">
            {options.map((option, i) => (
              <Checkbox
                key={i}
                checked={picked.includes(String(i))}
                onChange={(on) =>
                  pickMany(
                    on ? [...picked, String(i)] : picked.filter((each) => each !== String(i)),
                  )
                }
                label={option.label}
                hint={option.description}
                size="sm"
                disabled={disabled}
              />
            ))}
          </div>
        )}
        {note}
      </fieldset>
    );
  }
  if (asSegments(options)) {
    return (
      <fieldset disabled={disabled} className="min-w-0">
        {legend}
        <div className={disabled ? "cursor-not-allowed opacity-60" : undefined}>
          <Segmented
            options={options.map((option, i) => ({ value: String(i), label: option.label }))}
            value={picked[0] ?? ""}
            onChange={pick}
            cols={options.length as 2 | 3 | 4}
          />
        </div>
        {note}
      </fieldset>
    );
  }
  return (
    <div className="min-w-0">
      <RadioGroup
        label={label ?? ""}
        options={options.map((option, i) => ({
          value: String(i),
          label: option.label,
          ...(option.description !== undefined ? { hint: option.description } : {}),
        }))}
        value={picked[0] ?? ""}
        onChange={pick}
        size="sm"
        disabled={disabled}
      />
      {note}
    </div>
  );
}

/** Keeps what is being typed ("1.", "-") while the state holds the number it reads as. */
function NumberControl(props: FloeInputProps): ReactElement {
  const t = useFloeStrings();
  const { value, set, disabled } = useControl(props);
  const held = typeof value === "number" ? String(value) : typeof value === "string" ? value : "";
  const [text, setText] = useState(held);
  const reads = (typed: string): FloeValue => {
    const number = Number(typed);
    return typed.trim() === "" || !Number.isFinite(number) ? "" : number;
  };
  const shown = String(reads(text)) === held ? text : held;
  const { label, hint, min, max, unit, placeholder, required } = props;
  return (
    <NumberInput
      {...(label !== undefined ? { label } : {})}
      {...(hint !== undefined ? { hint } : {})}
      {...(min !== undefined ? { min } : {})}
      {...(max !== undefined ? { max } : {})}
      {...(unit !== undefined ? { unit } : {})}
      {...(placeholder !== undefined ? { placeholder } : {})}
      value={shown}
      onChange={(typed) => {
        setText(typed);
        set(reads(typed));
      }}
      required={required}
      disabled={disabled}
      size="sm"
      stepLabels={{ up: t.increase, down: t.decrease }}
    />
  );
}

export function FloeInput(props: FloeInputProps): ReactElement {
  const { value, set, disabled } = useControl(props);
  const { type, label, hint, multiline, placeholder, required } = props;
  if (type === "number") return <NumberControl {...props} />;
  const common = {
    ...(label !== undefined ? { label } : {}),
    ...(hint !== undefined ? { hint } : {}),
    required,
    value: value === undefined || value === null ? "" : String(value),
    size: "sm" as const,
    disabled,
  };
  if (type === "date") return <DateField {...common} label={label ?? ""} onChange={set} />;
  if (type === "time") return <TimeField {...common} label={label ?? ""} onChange={set} />;
  if (multiline) {
    return (
      <Textarea
        {...common}
        placeholder={placeholder}
        rows={3}
        onChange={(event) => set(event.target.value)}
        onKeyDown={submitOnModEnter}
      />
    );
  }
  return (
    <Input
      {...common}
      type={type}
      placeholder={placeholder}
      onChange={(event) => set(event.target.value)}
    />
  );
}
