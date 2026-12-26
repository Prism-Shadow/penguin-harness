// @vitest-environment jsdom
/**
 * Older rounds that join a conversation while it is still being filled upwards (transcript-rows.tsx).
 *
 * - The end the reader looks at stays drawn, also when one step of the filling is still waiting to
 *   be drawn and another runs before the filling of the shorter list has ended.
 */
import { createElement as h, createRef, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  TranscriptRows,
  type TranscriptRow,
} from "@prismshadow/penguin-library-session/web/chat/transcript-rows";

const ACT = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
let act: boolean | undefined;
let frames: (() => void)[] = [];
/** Whoever waits for a frame gets it. */
const frame = () => frames.splice(0).forEach((go) => go());
/** Everything React and the page have waiting is done. */
const settled = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((done) => setTimeout(done, 0));
};

beforeEach(() => {
  act = ACT.IS_REACT_ACT_ENVIRONMENT;
  // React's own order of work is what is tested: nothing may be pulled together.
  ACT.IS_REACT_ACT_ENVIRONMENT = false;
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (go: () => void) => frames.push(go));
  vi.stubGlobal("scheduler", { yield: () => Promise.resolve() });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  ACT.IS_REACT_ACT_ENVIRONMENT = act;
  vi.unstubAllGlobals();
});

/** A row as tall as a screen and with enough text to be a step of its own. */
const row = (key: string): TranscriptRow =>
  ({
    key,
    estHeight: 900,
    estChars: 5000,
    render: () => h("div", { key, "data-stream-block": key }),
  }) as TranscriptRow;
const recent = Array.from({ length: 8 }, (_, i) => row(`recent-${i}`));
const older = Array.from({ length: 20 }, (_, i) => row(`older-${i}`));

/** What the page around the list hands it, the same on every render. */
const scrollRef = createRef<HTMLDivElement>();
const around = {
  showAll: false,
  scrollRef,
  isFollowing: () => true,
  savedHeights: null,
  initialAnchorKey: null,
  initialAnchorOffsetPx: 0,
  hasPendingAnchorRestore: () => false,
  restoreEpoch: 0,
  preparePrependAnchor: () => {},
  filledAbove: () => {},
  evenOutRef: { current: null },
};

it("keeps the end drawn when older rounds join between two steps", async () => {
  let join = () => {};
  let joined = false;
  function Page() {
    const [blocks, setBlocks] = useState(recent);
    join = () => setBlocks([...older, ...recent]);
    useLayoutEffect(() => {
      if (blocks === recent) return;
      joined = true;
      // The next step's frame comes with this commit, and the commit is a long one: React lets
      // the page go on before it ends what belonged to the shorter list.
      frame();
      const until = performance.now() + 30;
      while (performance.now() < until);
    }, [blocks]);
    const rows = h(TranscriptRows, { ...around, blocks });
    return h("div", { ref: scrollRef }, h("div", null, rows));
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  root.render(h(Page));
  await settled();
  const drawn = () =>
    [...host.querySelectorAll<HTMLElement>("[data-stream-block]")].map(
      (el) => el.dataset.streamBlock,
    );
  expect(drawn().length).toBeLessThan(recent.length - 2);

  const ends: (string | undefined)[] = [];
  const watch = new MutationObserver(() => ends.push(drawn().at(-1)));
  watch.observe(host, { childList: true, subtree: true });
  // A step is taken and waits to be drawn; the older rounds are drawn before it.
  frame();
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
  join();
  await settled();
  expect(joined).toBe(true);
  expect(new Set(ends)).toEqual(new Set(["recent-7"]));

  watch.disconnect();
  root.unmount();
  await settled();
});
