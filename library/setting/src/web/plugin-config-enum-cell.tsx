/**
 * A table's choice cell without select chrome: the current option's full title as plain text,
 * wrapping when long. Pressing it opens a small menu of the options — the kit's portaled
 * `DropdownMenu` with radio rows, like every other menu in the app — so no scrolling ancestor
 * clips it; an option this machine cannot honour stays listed, greyed out, with the reason.
 * Keyboard (the menu's): opening focuses the checked row, the arrow keys move, Enter picks, Esc
 * closes this menu only, not an enclosing dialog.
 */
import {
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
        // Plain text that wraps; the hover wash and the focus ring say it can be pressed.
        className="w-full rounded-md px-1.5 py-1 text-start text-xs leading-snug break-words transition-colors duration-150 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 data-popup-open:bg-muted"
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
