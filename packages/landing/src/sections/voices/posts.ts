/**
 * What people have published about PenguinHarness, chosen by the product owner. Only real public
 * posts, word for word: "…" marks what was left out, `translation` is ours and is shown as such.
 * Nobody of the team, no private messages, nothing written by us. Without entries the section is
 * not on the page.
 */
export interface Voice {
  /** The post itself. */
  url: string;
  author: string;
  /** As the platform shows it, e.g. "@name"; not every platform has one. */
  handle?: string;
  /** A copy in assets/, not the platform's address. */
  portrait?: string;
  text: string;
  /** The language of `text`. */
  lang: string;
  translation?: { zh?: string; en?: string };
  /** YYYY-MM-DD. */
  date: string;
}

export const VOICES: readonly Voice[] = [];
