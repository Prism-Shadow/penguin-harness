/**
 * What the sidebar's fold moves beside the card, in the shell's own frame: the surface the window
 * becomes, how much of the sidebar's column is seen, and the title in the top bar. The stylesheet (window-chrome.css) says where each
 * rests, shown and hidden; this is the way between.
 */
import { run, type Edge, type Path } from "./fold-edge";

/** The lengths the ways are made of, in px, from the card's own style. */
interface Lengths {
  /** Where the card starts, with the sidebar shown and hidden. */
  open: number;
  hidden: number;
  /** Where the row's own buttons end: a title goes no further. */
  stop: number;
}

function lengthsOf(card: HTMLElement): Lengths {
  const style = getComputedStyle(card);
  const px = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
  return {
    open: px("--fold-open"),
    hidden: px("--fold-hidden"),
    stop: px("--fold-stop"),
  };
}

/** From here on the surface over an opening sidebar covers less than a twentieth. */
const FAINT = 0.95;

/** Every kind of part, and its way in these lengths. */
function ways({ open, hidden, stop }: Lengths): [selector: string, path: Path][] {
  const edge = (fold: number) => hidden + (open - hidden) * fold;
  /** The row starts at the open sidebar's edge or at its buttons' end; a title in it goes back. */
  const title = (fold: number) => `${Math.max(edge(fold), stop) - Math.max(open, stop)}px`;
  const titleBends = [(stop - hidden) / (open - hidden)];
  return [
    // The page's surface comes up over the chrome and the card; over a wallpaper the card goes.
    [".shell-ground", { at: (fold) => ({ opacity: 1 - fold }) }],
    ['[data-variant="flat"] .shell-card', { at: (fold) => ({ opacity: fold }) }],
    // The sidebar is under that surface, but for the last bit, which is too faint to show its bands.
    [
      ".pk-app-shell-body > [data-collapsible]",
      {
        at: (fold) => ({ zIndex: fold > FAINT ? "var(--layer-sticky)" : "auto" }),
        jumps: [FAINT],
      },
    ],
    // The bar's hairline (its opacity says whether anything is scrolled under it), and the docks' lines out to the edges.
    ...[".pk-page-bar:not([data-disabled])", "[data-page-viewport]"].map(
      (selector): [string, Path] => [
        selector,
        { at: (fold) => ({ scale: `1 ${1 - fold}` }), pseudoElement: "::after" },
      ],
    ),
    ...[
      ['.pk-dock[data-side="right"]', "::after"],
      ['.pk-dock[data-side="bottom"]', "::before"],
      ['.pk-dock[data-side="bottom"]', "::after"],
    ].map(([dock, pseudoElement]): [string, Path] => [
      `${dock}[data-state="open"]:not([data-fullscreen])`,
      { at: (fold) => ({ opacity: 1 - fold }), pseudoElement: pseudoElement! },
    ]),
    // The column is cut where the card's edge is, a pixel short of its ring.
    [
      "[data-sidebar-layout]",
      { at: (fold) => ({ clipPath: `inset(0 ${open - edge(fold) + 1}px 0 1px)` }) },
    ],
    [
      ".pk-page-bar-row > .pk-page-header > :is(.pk-page-header-media, .pk-page-header-content)",
      { at: (fold) => ({ insetInlineStart: title(fold) }), bends: titleBends },
    ],
    [
      "[data-fold-title]",
      { at: (fold) => ({ marginInlineStart: title(fold) }), bends: titleBends },
    ],
    [
      '.pk-page-bar-row:not(:empty), [data-top-row]:not([data-top-row="blank"])',
      {
        at: (fold) => ({
          insetInlineStart: `${edge(fold) - Math.max(open, stop)}px`,
          opacity: `var(--row-rule, 0)`,
        }),
        pseudoElement: "::before",
      },
    ],
  ];
}

/** Starts every part on screen on its way with the card's edge. */
export function runParts(shell: HTMLElement, card: HTMLElement, edge: Edge): Animation[] {
  // Every part is found before the first starts, so the browser works out their style once.
  const found = ways(lengthsOf(card)).flatMap(([selector, path]) =>
    [...shell.querySelectorAll(selector)]
      .filter((el) => el.checkVisibility())
      .map((el) => ({ el, path })),
  );
  return found.map(({ el, path }) => run(el, path, edge));
}
