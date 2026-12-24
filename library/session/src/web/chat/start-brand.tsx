/**
 * The brand over an empty chat, as it was before the kit (owner 2026-12-24): the penguin on its
 * white tile, the product's name large beside it and the line under both, the same in both modes.
 * The new-chat page and a conversation without messages show it.
 *
 * It stands in a size container named `start` (the room over the message box, its padding outside):
 * where that is narrow or low the block is drawn smaller, and in the narrowest the mark stands over
 * the name, which keeps to one line. The caller's `className` says how low the room may get before
 * the block leaves it to what stands beside it. An ancestor carries `ui-start`, the theme hook.
 */
import { cn } from "@prismshadow/penguin-kit";
import { PenguinLogo } from "@prismshadow/penguin-ui";
import { PENGUIN_LOGO_URL, S } from "@prismshadow/penguin-web/internal";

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
      <div className="flex max-w-full items-center justify-center gap-3 [@container_start_(width<20rem)_or_(height<15rem)]:gap-2 [@container_start_(width<15rem)]:flex-col">
        {/* A theme may draw its own penguin here (Doodle does). */}
        <div
          data-slot="brand-mark"
          className="size-12 shrink-0 [@container_start_(width<20rem)_or_(height<15rem)]:size-9"
        >
          {/* ui-allow hand-size: the tile's corner is a share of the tile, which follows the room */}
          <PenguinLogo src={PENGUIN_LOGO_URL} className="size-full rounded-[24%]" />
        </div>
        {/* The size, weight and tracking each theme gives its largest heading. */}
        <Name
          data-slot="title"
          className="min-w-0 text-start font-heading [font-size:var(--display-size)] [line-height:var(--display-leading)] [font-weight:var(--display-weight)] [letter-spacing:var(--display-tracking)] wrap-anywhere [@container_start_((width<20rem)_or_(height<15rem))_and_(width>=15rem)]:[font-size:1.5rem] [@container_start_(width<15rem)]:[font-size:1.25rem]"
        >
          {S.appName}
        </Name>
      </div>
      <p data-slot="tagline" className="text-sm text-balance text-muted-foreground">
        {S.chat.start.tagline}
      </p>
    </div>
  );
}

/**
 * A conversation without messages, over its message box: the new-chat page's brand. Whole or not at
 * all: with too little room it goes, instead of standing cut. The padding keeps it clear of the app
 * launcher's tab at the edge.
 */
export function EmptyChatBrand() {
  return (
    <div className="ui-start @container-[size]/start flex h-full items-center justify-center px-8">
      <StartBrand
        as="p"
        className="[@container_start_(height<7rem)]:hidden [@container_start_(width<15rem)_and_(height<9rem)]:hidden"
      />
    </div>
  );
}
