/**
 * The browser specs of the job "What the owner sees" (.github/workflows/kit-checks.yml): faults a
 * person notices at once and no unit test can, since they need a real browser's layout, focus and
 * frames. Each names what a red one means in plain words, which the job's summary repeats
 * (owner-sees-reporter.mjs).
 *
 * - `comesWith`: the branch that brings a spec that is not in this tree yet. It runs from the
 *   moment it is here; the entry can lose the line then. A spec that is missing without it stops
 *   the job, so a renamed one is not left out unseen.
 * - `known`: faults somebody is repairing. `title` is how the title of the red test begins, `says`
 *   how its error does (the page and width, say), `branch` the one that repairs it. Such a test runs
 *   and is named in the summary, and does not turn the job red. Anything else that goes wrong in it
 *   does.
 *
 * Run as a program, it prints the filters for Playwright.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const OWNER_SEES = [
  // Going from one page or conversation to another.
  { spec: "switch-steady", breaks: "Opening another conversation makes something jump or blink" },
  {
    spec: "switch-steady-panel",
    breaks: "The side panel jumps or blinks when another conversation is opened",
  },
  {
    spec: "page-switch",
    breaks: "Going to another page makes the message box or the sidebar jump",
  },
  {
    spec: "terminal-returns",
    breaks: "A terminal comes back empty, or is drawn anew, when its conversation is opened again",
  },
  // At rest.
  { spec: "still-at-rest", breaks: "A long conversation trembles while nobody touches it" },
  // The sidebar.
  {
    spec: "sidebar-list",
    breaks: "The sidebar's list moves under the pointer, or a row loses its place",
  },
  {
    spec: "sidebar-fold",
    breaks: "Folding the sidebar away makes the page or its top row jump",
  },
  {
    spec: "page-fold",
    breaks: "Something on the page jumps or is gone for a moment while the sidebar folds",
    known: [
      {
        title: "nothing on a page jumps as the sidebar folds",
        says: [
          "right dock at 1280",
          "app center at 1440",
          "app center at 1024",
          "app center at 900",
        ],
        branch: "kit/fold-costs",
      },
      {
        title: "nothing on a page jumps as the sidebar folds",
        says: [
          "agent at 1024",
          "agent at 900",
          "company calendar at",
          "company finance at 900",
          "company handbook at 1280",
          "plugins at 1280, unfolding",
          "plugins at 1024, unfolding",
          "plugins at 900, unfolding",
          "tasks at 1024",
          "tasks at 900",
          "usage at",
        ],
        branch: "kit/fold-forms",
      },
    ],
  },
  {
    spec: "fold-icons",
    breaks: "The sidebar's icons move or blink while it folds",
  },
  // Changing a width.
  { spec: "sidebar-row-width", breaks: "The sidebar's rows are cut or shift at some width" },
  {
    spec: "window-resize",
    breaks: "The page shakes or loses its place while the window is resized",
  },
  {
    spec: "follow-resize",
    breaks: "The end of a conversation slips away while a panel is resized",
  },
  {
    spec: "resize-restyle",
    breaks: "Dragging an edge costs more work in every frame than it should",
  },
  // What lies over what.
  { spec: "sticky-heads", breaks: "A row of the sidebar is drawn over a pinned heading" },
  { spec: "sticky-rows", breaks: "A pinned row of the conversation lets the text show through" },
  // Right-click menus.
  {
    spec: "context-menus",
    breaks: "A right-click menu or its keys do the wrong thing, or nothing",
  },
  // The message box.
  { spec: "composer-box", breaks: "The message box jumps, or loses the keyboard or typed text" },
  {
    spec: "composer-widths",
    breaks: "Something in the message box or its row is cut at some width",
  },
  { spec: "composer-markdown", breaks: "A message is not sent as it was typed" },
  {
    spec: "session-composer-focus",
    breaks: "The message box doesn't have the keyboard when a conversation is opened",
  },
  // Words that go elsewhere.
  { spec: "deleted-chat", breaks: "Words typed after a deletion land in another conversation" },
  { spec: "home-send-typing", breaks: "Words typed right after the first message are lost" },
  {
    spec: "window-focus",
    breaks: "The keyboard is on the wrong thing once a window has closed",
    known: [
      {
        title: "after deleting a conversation the focus is on the next row",
        says: ["expect(locator).toBeFocused() failed"],
        branch: "kit/typing-presses-nothing-2",
      },
    ],
  },
  // Pictures.
  { spec: "files-images", breaks: "A picture is invisible in the Files panel or in a reply" },
];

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
  // Playwright reads each as a pattern over the whole path: "dock" alone would also be mobile-dock.
  console.log(
    OWNER_SEES.filter(({ spec }) => here(spec))
      .map(({ spec }) => `e2e/${spec}.spec`)
      .join(" "),
  );
}
