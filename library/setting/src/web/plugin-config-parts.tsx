/** What the plugin settings pages share: a plugin's words, and a select over its options. */
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
} from "@prismshadow/penguin-kit";
import { localizedText, type Locale } from "@prismshadow/penguin-web/internal";

type Words = string | undefined;

/** Reads a plugin's own texts in `locale`; one it did not send stays undefined. */
export function pluginWords(locale: Locale) {
  function say(en: string, zh?: Words): string;
  function say(en: Words, zh?: Words): Words;
  function say(en: Words, zh?: Words): Words {
    return en === undefined ? undefined : localizedText(locale, en, zh);
  }
  return say;
}

export interface OptionChoice {
  value: string;
  label: string;
  /** Listed, greyed out, and not pickable. */
  disabled?: boolean;
}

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
      {/* The field size: these selects stand in forms, beside inputs of the same height. A name
          too long for a phone (a mirror's, with its host) takes a second line and is never cut:
          what tells two of them apart is its end. */}
      <SelectTrigger
        variant={variant}
        wrap
        className={cn("min-w-0", variant === "default" && "w-full", className)}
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
