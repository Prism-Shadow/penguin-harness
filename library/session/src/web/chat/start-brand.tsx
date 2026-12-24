/**
 * The brand over an empty chat, as it was before the kit (owner 2026-12-24): the penguin on its
 * white tile, the product's name large beside it and the line under both, the same in both modes.
 * The new-chat page and a conversation without messages show it.
 *
 * It stands in a size container named `start` (the room over the message box, its padding outside):
 * where that is narrow or low the block is drawn smaller, and the caller's `className` says how
 * low the room may get before the block leaves it to what stands beside it.
 */
import { Fragment } from "react";
import { cn } from "@prismshadow/penguin-kit";
import { PenguinLogo } from "@prismshadow/penguin-ui";
import { PENGUIN_LOGO_URL, S } from "@prismshadow/penguin-web/internal";

/**
 * The name with a place to break between its words ("Penguin" / "Harness"): one word to a reader,
 * but in a column too narrow for it at the largest text size it breaks there.
 */
function AppName() {
  return S.appName.split(/(?=[A-Z])/).map((word, i) => (
    <Fragment key={word}>
      {i > 0 && <wbr />}
      {word}
    </Fragment>
  ));
}

export function StartBrand({
  as: Name = "h1",
  className,
}: {
  /** The new-chat page's title is the name; a conversation has its own title over it. */
  as?: "h1" | "p";
  className?: string;
}) {
  return (
    <div
      data-slot="brand"
      className={cn("flex max-w-full flex-col items-center gap-1 text-center", className)}
    >
      <div className="flex max-w-full items-center justify-center gap-3 [@container_start_(width<20rem)_or_(height<15rem)]:gap-2">
        <PenguinLogo
          src={PENGUIN_LOGO_URL}
          className="size-12 shrink-0 rounded-[24%] [@container_start_(width<20rem)_or_(height<15rem)]:size-9"
        />
        {/* The theme's first heading rung, as every title of the page's own size had it. */}
        <Name
          data-slot="title"
          className="min-w-0 text-start font-heading [font-size:var(--ui-h1-size,2.25rem)] [line-height:var(--ui-h1-lh,1.1)] [font-weight:var(--ui-h1-weight,400)] [letter-spacing:var(--ui-h1-tracking,-0.03em)] wrap-anywhere [@container_start_(width<20rem)_or_(height<15rem)]:[font-size:1.5rem]"
        >
          <AppName />
        </Name>
      </div>
      <p data-slot="tagline" className="text-sm text-balance text-muted-foreground">
        {S.chat.start.tagline}
      </p>
    </div>
  );
}
