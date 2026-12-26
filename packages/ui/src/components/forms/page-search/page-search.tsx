/**
 * The page header's search box: the one a list page (Agents, App Center) puts at the start of its
 * title row's actions, so every page's search reads at the same size and in the same place.
 *
 * It is the form-rung search box (`SearchInput`, `field`, `sm`) — the height of the buttons beside
 * it, no magnifier, the placeholder saying what it searches — at the header's width: the whole
 * line on a phone, where the header's actions wrap under the title and the box grows into it, and
 * 14rem from `sm` up. A header narrower than the page (a catalog docked beside a conversation)
 * passes its own width classes instead. A ref reaches the `<input>`, for a page that puts the
 * caret there when it opens.
 */
import { forwardRef } from "react";
import { SearchInput } from "../search-input/search-input";
import type { SearchInputProps } from "../search-input/search-input";

export interface PageSearchProps extends Omit<
  SearchInputProps,
  "variant" | "size" | "icon" | "className"
> {
  /** The box's width classes, in place of the page header's own (see above). */
  widthClassName?: string;
}

/** The page header's width: the line on a phone, a fixed 14rem from `sm` up. */
const HEADER_WIDTH = "flex-1 sm:w-56 sm:flex-none";

export const PageSearch = forwardRef<HTMLInputElement, PageSearchProps>(function PageSearch(
  { widthClassName = HEADER_WIDTH, ...rest },
  ref,
) {
  return (
    <div className={`min-w-0 ${widthClassName}`}>
      <SearchInput ref={ref} size="sm" {...rest} />
    </div>
  );
});
