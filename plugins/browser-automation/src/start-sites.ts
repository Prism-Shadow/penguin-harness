/**
 * The built-in browser's start page sites, shared by both halves: the web half draws them as
 * shortcuts (web/new-tab-page.tsx), and the server answers each one's icon (server/site-icons.ts)
 * for exactly these and no other site. Plain data, so either half can import it.
 */
export const START_PAGE_SITE_URLS = [
  { id: "google", url: "https://www.google.com/" },
  { id: "bing", url: "https://www.bing.com/" },
  { id: "baidu", url: "https://www.baidu.com/" },
  { id: "github", url: "https://github.com/" },
  { id: "stackoverflow", url: "https://stackoverflow.com/" },
  { id: "wikipedia", url: "https://www.wikipedia.org/" },
] as const;

export type StartPageSiteId = (typeof START_PAGE_SITE_URLS)[number]["id"];

/** A start page site as the server looks it up: its id and the address of its home page. */
export interface StartPageSite {
  id: string;
  url: string;
}
