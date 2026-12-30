import type { Lang } from "../site/prefs"

/** Everything the home page asks of the roaster's app in its frame. */
export interface RoastShown {
  lang: Lang
  dark: boolean
  /** As wide as a phone, where there is room for more. */
  phone: boolean
  /** The burner went out. */
  trouble: boolean
  playing: boolean
}

/** The page tells the frame what to show by this event. */
export const ROAST_SHOW = "roast-show"
