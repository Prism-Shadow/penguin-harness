/** The lines a sentence takes, kept free of it: nothing here to see, to read out or to find. */
import { ItemDescription, cn } from "@prismshadow/penguin-kit";

export function Room({ of, className }: { of: string; className?: string }) {
  return (
    <ItemDescription
      aria-hidden
      data-room={of}
      className={cn("invisible line-clamp-none before:content-[attr(data-room)]", className)}
    />
  );
}
