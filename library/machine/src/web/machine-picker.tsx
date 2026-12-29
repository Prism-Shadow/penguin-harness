/**
 * The machine switch where a page or a section shows one machine at a time (the Plugins page's
 * header, the Settings dialog's Plugins page): the kit's `Select`, so it takes the kit's control
 * size like the search box and the selects beside it. The list is portaled by `Select`, so a
 * dialog's scrolling body does not clip it.
 *
 * The trigger names the field (`aria-label`); the selected option's text says which machine is
 * in view.
 */
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit";

export interface MachineChoice {
  value: string;
  label: string;
}

export function MachinePicker({
  choices,
  value,
  onChange,
  size = "sm",
  className = "max-w-48 shrink-0",
  "aria-label": ariaLabel,
}: {
  choices: readonly MachineChoice[];
  value: string;
  onChange: (value: string) => void;
  /** The control size of the controls beside it; the filter bar's `sm` by default. */
  size?: "sm" | "default";
  /**
   * The box the select fills: by default as wide as the machine's name (up to 12rem), so it
   * takes no more of a header row than its choice needs.
   */
  className?: string;
  "aria-label": string;
}) {
  return (
    <div className={`style-penguin ${className}`}>
      <Select
        items={choices}
        value={value}
        onValueChange={(next) => {
          if (next !== null && next !== value) onChange(next);
        }}
      >
        <SelectTrigger size={size} aria-label={ariaLabel} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
            <SelectItem key={choice.value} value={choice.value}>
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
