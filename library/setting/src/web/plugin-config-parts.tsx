/**
 * The plugin settings pages' own small pieces on the kit: a select whose options this machine may
 * not honour (listed, not pickable), and a state as the kit's Status with its meaning on hover.
 */
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Status,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  type RunStatus,
} from "@prismshadow/penguin-kit";

export interface OptionChoice {
  value: string;
  label: string;
  /** Listed, greyed out, and not pickable. */
  disabled?: boolean;
}

/** A select over choices some of which this machine cannot honour (listed, not pickable). */
export function OptionSelect({
  value,
  options,
  onChange,
  disabled,
  className,
  variant = "default",
  ...control
}: {
  value: string;
  options: readonly OptionChoice[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-errormessage"?: string;
  /** `plain`: a settings row's compact trigger (no edge, ⌃⌄ at the end). */
  variant?: "default" | "plain";
}) {
  return (
    <Select
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === "string" && next !== value) onChange(next);
      }}
    >
      {/* The field size: these selects stand in forms, beside inputs of the same height. */}
      <SelectTrigger
        variant={variant}
        className={cn(variant === "plain" ? "min-w-0" : "w-full min-w-0", className)}
        {...control}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A state as the kit's mark and our word; what it means, when the word alone does not say, on hover. */
export function StateMark({
  status,
  label,
  hint,
}: {
  status: RunStatus;
  label: string;
  hint?: string;
}) {
  const mark = (
    <Status status={status} className="text-xs">
      {label}
    </Status>
  );
  if (hint === undefined) return mark;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex min-w-0" />}>{mark}</TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
