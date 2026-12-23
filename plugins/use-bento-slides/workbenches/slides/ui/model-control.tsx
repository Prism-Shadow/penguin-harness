import { createRoot } from "react-dom/client";
import { useState } from "react";
import {
  FormPicker,
  MenuSelectBody,
  ModelSelect,
  type ModelSelectMark,
} from "@prismshadow/penguin-ui";

export type Model = {
  provider: string;
  modelId: string;
  label?: string;
  /** The model's mark as the app's picker draws it; absent from an app older than the field. */
  mark?: ModelSelectMark | null;
};

export function mountModelControl(element: HTMLElement, choose: () => void) {
  const root = createRoot(element);
  return (
    model: Model | null,
    label: string,
    name: string,
    disabled: boolean,
    expanded: boolean,
  ) => {
    const display = model?.label || model?.modelId || label;
    element.title = name + " · " + display;
    root.render(
      <ModelSelect
        label={display}
        provider={model?.provider ?? null}
        {...(model?.mark !== undefined && { mark: model.mark })}
        ariaLabel={name + " · " + display}
        tooltip={name + " · " + display}
        variant="form"
        disabled={disabled}
        muted={!model}
        expanded={expanded}
        onClick={choose}
      />,
    );
  };
}

type Thinking = {
  defaultLevel: string;
  title: string;
  names: Record<string, string>;
  options: Array<{ value: string; label: string }>;
  /** From a model's options: the level each stored level applies as on that model. */
  appliesAs?: Record<string, string>;
};

function EffortControl({
  levels,
  value,
  disabled,
  pick,
}: {
  levels: Thinking;
  value: string;
  disabled: boolean;
  pick: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const shown = levels.appliesAs?.[value] ?? value;
  const name = levels.names[shown] ?? shown;
  return (
    <FormPicker
      open={open}
      setOpen={setOpen}
      disabled={disabled}
      label={name}
      ariaLabel={levels.title + " · " + name}
      menuClass="w-max min-w-36"
    >
      <MenuSelectBody
        title={levels.title}
        options={levels.options}
        value={shown}
        onPick={(level) => {
          setOpen(false);
          // Written as picked, even the level a stored one the model does not list is shown as.
          pick(level);
        }}
      />
    </FormPicker>
  );
}

export function mountEffortControl(element: HTMLElement, pick: (value: string) => void) {
  const root = createRoot(element);
  return (levels: Thinking | null, pin: string | null, disabled: boolean) => {
    // A model with fewer than two levels to choose between gets no control.
    root.render(
      levels && levels.options.length >= 2 && (
        <EffortControl
          levels={levels}
          value={pin || levels.defaultLevel}
          disabled={disabled}
          pick={pick}
        />
      ),
    );
  };
}
