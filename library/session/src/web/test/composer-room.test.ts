// @vitest-environment jsdom
/**
 * The message box and the bottom panel in a low window (dock/composer-height.ts): the window
 * decides both, and neither answers the other.
 *
 * The page here is a model of its layout: the panel stands on the bottom edge by its own rule, the
 * page's foot on the panel, inside the wrapper that marks its arrival, and the text grows with its
 * lines up to its style sheet's limit.
 *
 * - One size of the window has one height of the box and one of the panel, by whatever steps and
 *   from whichever side it was reached, with one line and with ten. Both stand in the first frame.
 * - The text gives way first: one line is whole in the lowest window, and what stands around the
 *   text, with notices and queued messages too, is in view as long as the panel can give way.
 * - A list open over the text takes its room from the messages: the panel stands still, and the text
 *   gives way only for the list's least height.
 * - What the window changed is told apart from what was written: the panel gives a motion only to
 *   the second.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  composerChangedByRoom,
  composerHeight,
  fitComposer,
} from "@prismshadow/penguin-library-session/web/dock/composer-height";
import { bottomDockHeight } from "@prismshadow/penguin-library-session/web/dock/bottom-dock-size";

// All it takes from the app, whose sources take longer to load than the test to run.
vi.mock("@prismshadow/penguin-web/internal", () => ({
  COARSE_POINTER_QUERY: "(pointer: coarse)",
  hasNativeResizeObserver: () => false,
}));

const LINE = 26;
/** The text's edge above its first line and its greatest height. */
const [EDGE, TALLEST] = [8, 176];
/** What stands around the text: the buttons and the row under the box, and with two notices. */
const [PLAIN, NOTICES] = [84, 214];
/** How far the foot reaches over the transcript, and what the window has over and under the page. */
const [LAP, TOP, UNDER] = [12, 63, 8];

let observers: (() => void)[] = [];
let stop: (() => void) | undefined;

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  stop?.();
  stop = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function page(touch: boolean, around = PLAIN) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: touch && query === "(pointer: coarse)",
  }));
  const now = { window: 860, lines: 1, around };
  document.body.innerHTML = `
    <div data-dock-host><div data-dock-area><div data-prompt-input-room><div data-wrapper>
      <div data-foot><div><form data-slot="composer">
        <textarea></textarea>
      </form></div></div>
    </div></div></div></div>`;
  const find = <T extends HTMLElement>(at: string) => document.querySelector<T>(at)!;
  const foot = find("[data-foot]");
  const editor = find<HTMLTextAreaElement>("textarea");
  // The style sheets' part, given here: jsdom works each one out anew, some thousand times a test.
  const styles = {
    maxHeight: `${TALLEST}px`,
    lineHeight: `${LINE}px`,
    paddingTop: `${EDGE}px`,
  };
  vi.stubGlobal("getComputedStyle", (el: Element) => (el === editor ? styles : {}));
  /** A limit counts where the style sheet reads it: under its class. */
  const limit = (under: string, name: string) =>
    foot.classList.contains(under)
      ? parseFloat(foot.style.getPropertyValue(name)) || Infinity
      : Infinity;
  const words = () => now.lines * LINE;
  const text = () =>
    Math.min(
      words() + EDGE,
      TALLEST,
      limit("dock-composer-short", "--dock-composer-text-max-height"),
    );
  const footTall = () =>
    Math.min(now.around + text(), limit("dock-composer-scroll", "--dock-composer-max-height"));
  const panel = () =>
    bottomDockHeight(0.4, {
      host: now.window - 2 * UNDER,
      area: now.window - TOP - UNDER,
      composer: composerHeight(),
      touch,
    });
  const floor = () => now.window - UNDER;
  const lay = (
    el: HTMLElement,
    rect: () => [top: number, bottom: number],
    whole?: () => number,
  ) => {
    el.getBoundingClientRect = () => {
      const [top, bottom] = rect();
      return new DOMRect(0, top, 600, bottom - top);
    };
    const tall = () => rect()[1] - rect()[0];
    Object.defineProperties(el, {
      offsetWidth: { get: () => 600 },
      offsetHeight: { get: tall },
      clientHeight: { get: () => tall() - (el === editor ? EDGE : 0) },
      scrollHeight: { get: whole ?? tall },
    });
  };
  const footTop = () => floor() - panel() - footTall();
  lay(find("[data-dock-host]"), () => [UNDER, floor()]);
  lay(find("[data-dock-area]"), () => [UNDER, floor()]);
  lay(find("[data-prompt-input-room]"), () => [TOP, floor() - panel()]);
  lay(find("[data-wrapper]"), () => [footTop() + LAP, floor() - panel()]);
  lay(
    foot,
    () => [footTop(), floor() - panel()],
    () => now.around + text(),
  );
  lay(foot.firstElementChild as HTMLElement, () => [footTop(), footTop() + now.around + text()]);
  lay(
    editor,
    () => [footTop(), footTop() + text()],
    () => Math.max(words(), text() - EDGE),
  );
  stop = fitComposer(foot);
  /** A frame: whoever watches a size hears of it once. */
  const frame = () => {
    for (const heard of observers) heard();
    return `box ${footTall()}, panel ${panel()}`;
  };
  /** What of the foot is out of sight. */
  const cut = () => now.around + text() - footTall();
  return { now, frame, footTall, text, cut };
}

describe("fitComposer", () => {
  for (const touch of [false, true])
    for (const around of [PLAIN, NOTICES])
      for (const lines of [1, 10, 40])
        it(`has one arrangement for one window: ${lines} lines, ${around} px around them, ${touch ? "a finger" : "a mouse"}`, () => {
          const { now, frame, text, cut } = page(touch, around);
          now.lines = lines;
          for (let i = 0; i < 9; i += 1) frame();
          const seen = new Map<number, string>();
          const visit = (height: number) => {
            now.window = height;
            const first = frame();
            for (let i = 0; i < 2; i += 1)
              expect(frame(), `a later frame at ${height} px`).toBe(first);
            expect(first, `another way to ${height} px`).toBe(seen.get(height) ?? first);
            seen.set(height, first);
            expect(text(), `the text at ${height} px`).toBeGreaterThanOrEqual(LINE + EDGE);
            // The panel gives way to its row of tabs, under a finger to its own minimum.
            const all = height - TOP - UNDER;
            const panel = touch ? Math.max(140, Math.min(188, all - 188)) : 46;
            if (around + LINE + EDGE <= all - panel)
              expect(cut(), `out of sight at ${height} px`).toBe(0);
          };
          for (const [tall, step] of [
            [860, 40],
            [600, 4],
            [480, 1],
          ] as const) {
            for (let height = tall; height >= 420; height -= step) visit(height);
            for (let height = 420; height <= tall; height += step) visit(height);
          }
          for (const height of [860, 500, 460, 500, 860, 420, 500]) visit(height);
        });

  for (const window of [900, 620, 480, 420])
    it(`leaves the panel and the text as they are while a list is open over them, ${window} px high`, () => {
      const { now, frame, text } = page(false);
      now.window = window;
      now.lines = 5;
      for (let i = 0; i < 3; i += 1) frame();
      const [before, words] = [composerHeight(), text()];
      const list = document.createElement("div");
      list.setAttribute("data-composer-list", "");
      Object.defineProperty(list, "offsetHeight", { value: 280 });
      document.querySelector("form")!.prepend(list);
      now.around += 280;
      for (let i = 0; i < 3; i += 1) {
        frame();
        expect(composerHeight()).toBe(before);
        expect(text()).toBe(words);
      }
      list.remove();
      now.around -= 280;
      now.lines = 1;
      for (let i = 0; i < 3; i += 1) frame();
      expect(composerHeight()).toBe(PLAIN + LINE + EDGE);
    });

  it("tells a change the window made from one that was written", () => {
    const { now, frame } = page(false);
    now.lines = 10;
    frame();
    now.window = 440;
    frame();
    expect(composerHeight()).toBe(440 - TOP - UNDER - 140);
    expect(composerChangedByRoom()).toBe(true);
    now.lines = 2;
    frame();
    expect(composerHeight()).toBe(PLAIN + 2 * LINE + EDGE);
    expect(composerChangedByRoom()).toBe(false);
  });
});
