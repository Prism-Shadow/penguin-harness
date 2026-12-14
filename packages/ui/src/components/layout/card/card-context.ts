/**
 * The card's padding context, in a module of its own so the compound slots in
 * `@prismshadow/penguin-ui/primitives` read the same value as `CardHeader` without the root entry
 * exporting it.
 */
import { createContext } from "react";

export type CardPadding = "none" | "sm" | "md";

/** The enclosing card's padding, so a header knows whether it is a title row or a ruled strip. */
export const CardPaddingContext = createContext<CardPadding>("sm");
