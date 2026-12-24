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
  /** The room beside a list's rows. */
  gap: number;
  /** The page's surface, a colour. */
  ground: string;
  /** How high the foot's column of icons stands over the account's picture; nothing in a
   * company's low window, which does without them. */
  foot: number;
}

function lengthsOf(card: HTMLElement, ground: Element, footIcons: Element | null): Lengths {
  const style = getComputedStyle(card);
  const px = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
  return {
    open: px("--fold-open"),
    hidden: px("--fold-hidden"),
    stop: px("--fold-stop"),
    gap: px("--fold-gap"),
    ground: getComputedStyle(ground).backgroundColor,
    foot: footIcons?.checkVisibility() ? px("--fold-foot") : 0,
  };
}

/** Every kind of part, and its way in these lengths. */
function ways({
  open,
  hidden,
  stop,
  gap,
  foot,
  ground,
}: Lengths): [selector: string, path: Path][] {
  const edge = (fold: number) => hidden + (open - hidden) * fold;
  /** The row starts at the open sidebar's edge or at its buttons' end; a title in it goes back. */
  const title = (fold: number) => `${Math.max(edge(fold), stop) - Math.max(open, stop)}px`;
  const titleBends = [(stop - hidden) / (open - hidden)];
  /** The foot's icons stand beside the account's name, and folded in a column above its picture. An
   * icon is not dimmed in one place before it is whole in the other: the column comes before the
   * edge reaches the first of the row, which stays as it is until it is covered. The lists' rows
   * have left its place by the time it does, and none is there before `last`: the spring goes a
   * little past the end, and a room of less than nothing would scroll a list that is at its end. */
  const [last, clear, whole] = [0.1, 0.75, 1.5].map(
    (gaps) => 1 - (gap * gaps) / (open - hidden),
  ) as [number, number, number];
  const room = (fold: number) => foot * Math.min(1, Math.max(0, (last - fold) / (last - clear)));
  const column = (fold: number) => Math.min(1, Math.max(0, (clear - fold) / (clear - whole)));
  return [
    [".pk-sidebar-container", { at: (fold) => ({ width: `${edge(fold)}px` }) }],
    // What only one state shows is gone, or there, a little after the edge has passed over it.
    [
      '.pk-sidebar-container [data-only="open"]:not(.sidebar-foot > *)',
      { at: (fold) => ({ opacity: Math.max(0, fold * 1.8 - 0.8) }), bends: [0.8 / 1.8] },
    ],
    [
      '.pk-sidebar-container [data-only="rail"]:not(.sidebar-foot-rail)',
      { at: (fold) => ({ opacity: Math.max(0, 1 - fold * 1.8) }), bends: [1 / 1.8] },
    ],
    [".sidebar-foot-rail", { at: (fold) => ({ opacity: column(fold) }), bends: [clear, whole] }],
    [
      ".main-lists",
      { at: (fold) => ({ marginBlockEnd: `${room(fold)}px` }), bends: [last, clear] },
    ],
    // Rows both states show: as long as the edge leaves them.
    [
      "[data-fold-rows] .sidebar-row",
      {
        at: (fold) => ({
          width: `calc(100% * ${fold} + ${(hidden - gap * 2) * (1 - fold)}px)`,
        }),
      },
    ],
    // A pinned heading's fill is what lies behind it, which turns into the page's surface. Over the
    // window's material and over a picture it has none.
    [
      ":root:not([data-vibrancy]) .ui-shell:not([data-wallpaper]) .pk-sidebar-container .sticky",
      {
        at: (fold) => ({
          backgroundColor: `color-mix(in srgb, var(--sidebar) ${Math.min(100, Math.max(0, fold * 100))}%, ${ground})`,
        }),
      },
    ],
    // The page's surface comes up over the chrome and the card; over a wallpaper the card goes.
    [".shell-ground", { at: (fold) => ({ opacity: 1 - fold }) }],
    ['[data-variant="flat"] .shell-card', { at: (fold) => ({ opacity: fold }) }],
    // The bar's hairline (its opacity says whether anything is scrolled under it), and the docks' lines out to the edges.
    ...[".pk-page-bar:not([data-disabled])", "[data-page-viewport]"].map(
      (selector): [string, Path] => [
        selector,
        { at: (fold) => ({ scale: `1 ${1 - fold}` }), pseudoElement: "::after" },
      ],
    ),
    ...[
      ['.pk-dock[data-side="right"]', "::after"],
      ['.pk-dock[data-side="bottom"]', "::after"],
    ].map(([dock, pseudoElement]): [string, Path] => [
      `${dock}[data-state="open"]:not([data-fullscreen])`,
      { at: (fold) => ({ opacity: 1 - fold }), pseudoElement: pseudoElement! },
    ]),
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
  const ground = shell.querySelector(".shell-ground") ?? card;
  const footIcons = shell.querySelector(".sidebar-foot-rail");
  // Every part is found before the first starts, so the browser works out their style once.
  const found = ways(lengthsOf(card, ground, footIcons)).flatMap(([selector, path]) =>
    [...shell.querySelectorAll(selector)]
      .filter((el) => el.checkVisibility())
      .map((el) => ({ el, path })),
  );
  return found.map(({ el, path }) => run(el, path, edge));
}
