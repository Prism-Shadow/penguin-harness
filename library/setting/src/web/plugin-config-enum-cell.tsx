/**
 * A table's choice cell without select chrome: the current option's full title as text, wrapping when
 * long, which opens a menu of the options. One this machine cannot honour is listed with the reason.
 */
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit";

export interface EnumCellOption {
  value: string;
  title: string;
  /** Why this machine cannot honour it; set, the option is listed but cannot be picked. */
  unavailable?: string;
}

export function EnumCell({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: EnumCellOption[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${label}: ${current?.title ?? value}`}
        disabled={disabled}
        // Text that wraps in its column.
        render={<Button variant="ghost" size="xs" align="start" />}
      >
        {current?.title ?? value}
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={label} className="w-56">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next: unknown) => {
            if (typeof next === "string" && next !== value) onChange(next);
          }}
        >
          {options.map((o) => (
            <DropdownMenuRadioItem
              key={o.value}
              value={o.value}
              disabled={o.unavailable !== undefined}
              className="items-start"
            >
              <span className="flex min-w-0 flex-col">
                <span>{o.title}</span>
                {o.unavailable !== undefined && (
                  <span className="text-xs text-muted-foreground">{o.unavailable}</span>
                )}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
