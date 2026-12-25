/**
 * The browser specs of the jobs "What the owner sees" (.github/workflows/kit-checks.yml): faults a
 * person notices at once and no unit test can, since they need a real browser's layout, focus and
 * frames. Each names what a red one means in plain words, which their summaries repeat
 * (owner-sees-reporter.mjs).
 *
 * - `minutes`: what it took on GitHub. The job runs on machines side by side, and the specs are
 *   dealt out by this.
 * - `comesWith`: the branch that brings a spec that is not in this tree yet. It runs from the
 *   moment it is here; the entry can lose the line then. A spec that is missing without it stops
 *   the job, so a renamed one is not left out unseen.
 * - `known`: faults somebody is repairing. `title` is how the title of the red test begins, `says`
 *   how its error does (the page and width, say), `branch` the one that repairs it. Such a test runs
 *   and is named in the summary, and does not turn the job red. Anything else that goes wrong in it
 *   does.
 *
 * Run as a program, it prints the filters for Playwright; with `1/2`, those of the first of two
 * machines; with names of specs after that, of those alone, whether they stand in the list or not.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const OWNER_SEES = [
  // Going from one page or conversation to another.
  {
    spec: "switch-steady",
    minutes: 6.8,
    breaks: "Opening another conversation makes something jump or blink",
  },
  {
    spec: "switch-steady-panel",
    minutes: 1.4,
    breaks: "The side panel jumps or blinks when another conversation is opened",
  },
  {
    spec: "page-switch",
    minutes: 1.4,
    breaks: "Going to another page makes the message box or the sidebar jump",
  },
  {
    spec: "terminal-returns",
    minutes: 0.6,
    breaks: "A terminal comes back empty, or is drawn anew, when its conversation is opened again",
  },
  // At rest.
  {
    spec: "still-at-rest",
    minutes: 1.9,
    breaks: "A long conversation trembles while nobody touches it",
  },
  // The sidebar.
  {
    spec: "sidebar-list",
    minutes: 3.8,
    breaks: "The sidebar's list moves under the pointer, or a row loses its place",
  },
  {
    spec: "sidebar-fold",
    minutes: 4.2,
    breaks: "Folding the sidebar away makes the page or its top row jump",
  },
  {
    spec: "page-fold",
    minutes: 9.7,
    breaks: "Something on the page jumps or is gone for a moment while the sidebar folds",
  },
  {
    spec: "fold-icons",
    minutes: 1.4,
    breaks: "The sidebar's icons move or blink while it folds",
  },
  // Changing a width.
  {
    spec: "sidebar-row-width",
    minutes: 0.2,
    breaks: "The sidebar's rows are cut or shift at some width",
  },
  {
    spec: "window-resize",
    minutes: 0.8,
    breaks: "The page shakes or loses its place while the window is resized",
  },
  {
    spec: "follow-resize",
    minutes: 0.3,
    breaks: "The end of a conversation slips away while a panel is resized",
  },
  {
    spec: "reading-resize",
    minutes: 0.5,
    breaks: "The words being read are gone once the window has another width",
  },
  {
    spec: "resize-restyle",
    minutes: 0.2,
    breaks: "Dragging an edge costs more work in every frame than it should",
  },
  {
    spec: "scroll-cost",
    minutes: 0.9,
    breaks: "Scrolling a long conversation costs more work in every frame than it should",
  },
  // What lies over what.
  {
    spec: "sticky-heads",
    minutes: 1.3,
    breaks: "A row of the sidebar is drawn over a pinned heading",
  },
  {
    spec: "sticky-rows",
    minutes: 0.4,
    breaks: "A pinned row of the conversation lets the text show through",
  },
  // Right-click menus.
  {
    spec: "context-menus",
    minutes: 1.4,
    breaks: "A right-click menu or its keys do the wrong thing, or nothing",
  },
  // The message box.
  {
    spec: "composer-box",
    minutes: 2.8,
    breaks: "The message box jumps, or loses the keyboard or typed text",
  },
  {
    spec: "composer-widths",
    minutes: 1.9,
    breaks: "Something in the message box or its row is cut at some width",
  },
  { spec: "composer-markdown", minutes: 0.2, breaks: "A message is not sent as it was typed" },
  {
    spec: "session-composer-focus",
    minutes: 0.3,
    breaks: "The message box doesn't have the keyboard when a conversation is opened",
  },
  // Words that go elsewhere.
  {
    spec: "deleted-chat",
    minutes: 0.4,
    breaks: "Words typed after a deletion land in another conversation",
  },
  {
    spec: "home-send-typing",
    minutes: 0.3,
    breaks: "Words typed right after the first message are lost",
  },
  {
    spec: "window-focus",
    minutes: 0.8,
    breaks: "The keyboard is on the wrong thing once a window has closed",
  },
  // Pictures.
  {
    spec: "files-images",
    minutes: 0.5,
    breaks: "A picture is invisible in the Files panel or in a reply",
  },
  // Apps that Agents build.
  {
    spec: "page-classes",
    minutes: 0.1,
    breaks: "An app's page keeps the layout of a narrow window in a wide one",
  },
  {
    spec: "page-sheet",
    minutes: 0.1,
    breaks: "Headings in an app's page look printed twice; on paper a message lies over its text",
  },
  // Edges, the phone, and when something goes wrong.
  {
    spec: "resize-handles",
    minutes: 2.1,
    breaks: "An edge can't be taken, or something lies over it",
  },
  { spec: "mobile-dock", minutes: 0.7, breaks: "On a phone something of a panel can't be reached" },
  { spec: "open-pages-overflow", minutes: 0.4, breaks: "An open page can't be reached on a phone" },
  {
    spec: "server-away",
    minutes: 3.9,
    breaks: "The line about a server that is away covers or moves something",
  },
  {
    spec: "llm-errors",
    minutes: 0.2,
    breaks: "A failed answer says the wrong thing or offers no way on",
  },
];

/**
 * The specs of each of `machines`, the longest first and each to the machine with the least to do:
 * they end at about the same time.
 */
export function dealt(specs, machines) {
  const each = Array.from({ length: machines }, () => ({ minutes: 0, specs: [] }));
  for (const one of [...specs].sort((a, b) => b.minutes - a.minutes)) {
    const next = each.reduce((least, at) => (at.minutes < least.minutes ? at : least));
    next.specs.push(one);
    next.minutes += one.minutes;
  }
  return each.map(({ specs }) => specs);
}

const here = (spec) => existsSync(new URL(`${spec}.spec.mjs`, import.meta.url));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const missing = OWNER_SEES.filter(({ spec }) => !here(spec));
  for (const { spec, comesWith } of missing)
    console.error(
      comesWith
        ? `${spec}: not in this tree yet, it comes with ${comesWith}`
        : `${spec}: no such spec. Was it renamed? Say so in packages/web/e2e/owner-sees.mjs`,
    );
  if (missing.some(({ comesWith }) => !comesWith)) process.exit(1);
  const [, machine, machines] = /^([1-9])\/([1-9])$/.exec(process.argv[2] ?? "1/1") ?? [];
  if (machine === undefined || Number(machine) > Number(machines)) {
    console.error(`${process.argv[2]}: which machine of how many, such as 1/2`);
    process.exit(1);
  }
  const named = process.argv.slice(3);
  const present = (
    named.length === 0
      ? OWNER_SEES
      : named.map(
          (name) => OWNER_SEES.find(({ spec }) => spec === name) ?? { spec: name, minutes: 1 },
        )
  ).filter(({ spec }) => here(spec));
  const mine = dealt(present, Number(machines))[machine - 1];
  // Playwright reads each as a pattern over the whole path: "dock" alone would also be mobile-dock.
  console.log(mine.map(({ spec }) => `e2e/${spec}.spec`).join(" "));
}
