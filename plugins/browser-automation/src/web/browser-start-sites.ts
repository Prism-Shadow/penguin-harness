import { ICONS } from "@prismshadow/penguin-ui";

/**
 * The start page's common sites, each drawn as the glyph of what it is for — a search engine's
 * lens, a code host's brackets, a Q&A site's question mark, an encyclopedia's open book — never a
 * letter of its name, which the tile already shows under the glyph.
 */
export const START_PAGE_SITES = [
  { id: "google", url: "https://www.google.com/", glyph: ICONS.search },
  { id: "bing", url: "https://www.bing.com/", glyph: ICONS.search },
  { id: "baidu", url: "https://www.baidu.com/", glyph: ICONS.search },
  { id: "github", url: "https://github.com/", glyph: ICONS.angleBrackets },
  { id: "stackoverflow", url: "https://stackoverflow.com/", glyph: ICONS.helpCircle },
  { id: "wikipedia", url: "https://www.wikipedia.org/", glyph: ICONS.bookOpen },
] as const;

export type StartPageSiteId = (typeof START_PAGE_SITES)[number]["id"];
