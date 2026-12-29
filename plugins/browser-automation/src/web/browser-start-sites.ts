import {
  BookOpenIcon,
  CircleQuestionMarkIcon,
  CodeIcon,
  SearchIcon,
  type LucideIcon,
} from "lucide-react";
import { START_PAGE_SITE_URLS, type StartPageSiteId } from "../start-sites";

/**
 * What stands in for a start page site's own icon when it cannot be had: the glyph of what the
 * site is for — a search engine's lens, a code host's brackets, a Q&A site's question mark, an
 * encyclopedia's open book — never a letter of its name, which the tile already shows under it.
 */
const GLYPHS: Record<StartPageSiteId, LucideIcon> = {
  google: SearchIcon,
  bing: SearchIcon,
  baidu: SearchIcon,
  github: CodeIcon,
  stackoverflow: CircleQuestionMarkIcon,
  wikipedia: BookOpenIcon,
};

/** The start page's common sites, in the order the page shows them, each with its fallback glyph. */
export const START_PAGE_SITES = START_PAGE_SITE_URLS.map((site) => ({
  ...site,
  glyph: GLYPHS[site.id],
}));

export type { StartPageSiteId };
