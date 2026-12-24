/**
 * A choice made by its picture: a theme, light or dark, a typeface. One radio group, so it is one
 * tab stop and the arrow keys move the choice, with a picture and a name to each option. The radio
 * itself covers the whole option and is not drawn; what it says is drawn by the picture's ring and
 * the weight of the name, so the chosen one is not told by colour alone.
 */
import { useId, type ComponentProps, type ReactNode } from "react";
import { PlusIcon } from "lucide-react";
import { Button, RadioGroup, RadioGroupItem, Spinner, cn } from "@prismshadow/penguin-kit";

export function PictureChoices<T extends string>({
  value,
  onChange,
  labelledBy,
  describedBy,
  className,
  children,
}: {
  value: T;
  onChange: (next: T) => void;
  /** The id of the text that names the group. */
  labelledBy: string;
  describedBy?: string | undefined;
  /** Its grid's columns. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
      value={value}
      onValueChange={(next) => onChange(next as T)}
      className={cn("gap-3", className)}
    >
      {children}
    </RadioGroup>
  );
}

export function PictureChoice({
  value,
  name,
  note,
  className,
  children,
}: {
  value: string;
  name: ReactNode;
  /** A quieter line under the name (the face a theme brings). */
  note?: ReactNode;
  /** The picture's size. */
  className?: string;
  /** The picture, which says nothing the name does not. */
  children: ReactNode;
}) {
  const id = useId();
  return (
    <label className="group/choice relative isolate flex min-w-0 flex-col items-center gap-2 text-center text-sm">
      <RadioGroupItem
        value={value}
        aria-labelledby={id}
        className="absolute inset-0 z-raised aspect-auto size-full rounded-lg opacity-0 after:hidden"
      />
      <span
        aria-hidden
        className={cn(
          "relative block w-full overflow-hidden rounded-lg ring-1 ring-foreground/15 outline-ring",
          "transition-shadow duration-(--duration-state) ease-(--ease-out)",
          "group-hover/choice:ring-foreground/30 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-6",
          "peer-data-checked:ring-2 peer-data-checked:ring-primary peer-data-checked:ring-offset-2 peer-data-checked:ring-offset-card",
          // The chosen one keeps its ring under the pointer.
          "peer-data-checked:group-hover/choice:ring-primary",
          className,
        )}
      >
        {children}
      </span>
      <span
        id={id}
        // A name may be a little wider than its picture: no word breaks for a letter.
        className="-mx-1 self-stretch text-muted-foreground wrap-break-word peer-data-checked:font-medium peer-data-checked:text-foreground"
      >
        {name}
        {note !== undefined && (
          <span className="block text-xs font-normal text-muted-foreground">{note}</span>
        )}
      </span>
    </label>
  );
}

/** After the last choice, the way to one that is not among them: a button drawn as an empty picture. */
export function PlusTile({
  picture,
  busy = false,
  className,
  children,
  ...props
}: ComponentProps<typeof Button> & {
  /** The picture's size. */
  picture: string;
  /** What it asked for is on its way. */
  busy?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      className={cn(
        "group/plus flex h-auto w-full min-w-0 flex-col items-center gap-2 self-start border-0 p-0 font-normal whitespace-normal text-muted-foreground outline-none hover:bg-transparent aria-expanded:bg-transparent",
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          "flex w-full items-center justify-center rounded-lg border border-dashed border-foreground/25 outline-ring group-hover/plus:border-foreground/40 group-aria-expanded/plus:border-foreground/40 group-focus-visible/plus:outline-2 group-focus-visible/plus:outline-offset-2",
          picture,
        )}
      >
        {busy ? <Spinner /> : <PlusIcon aria-hidden className="size-5" />}
      </span>
      {children}
    </Button>
  );
}
