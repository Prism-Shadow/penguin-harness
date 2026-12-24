/**
 * Telling the person that a conversation has finished (lib/completion-notice.ts).
 *
 * - Given the desktop shell, the page hands it every finish, looked at or not, and shows nothing
 *   itself: the shell knows of the other windows. A conversation it asks for is opened.
 * - Given a browser, or a shell older than this, the page notifies by itself while nobody looks at
 *   it; a click brings its window forward and opens the conversation.
 * - Given a platform that refuses the notification, the page goes on.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { announceFinished, onNoticeOpened } from "../src/lib/completion-notice";

const notice = { sessionId: "session-1", title: "Finished", body: "Trial" };

afterEach(() => void vi.unstubAllGlobals());

/** The page in its window: what the shell hands it, and whether somebody looks at it. */
function page({ bridge, watched = false }: { bridge?: object; watched?: boolean }) {
  const focus = vi.fn();
  const shown: Array<{ title: string; onclick?: () => void; close: () => void }> = [];
  vi.stubGlobal("window", { focus, ...(bridge ? { penguinNotices: bridge } : {}) });
  vi.stubGlobal("document", { hidden: false, hasFocus: () => watched });
  vi.stubGlobal(
    "Notification",
    class {
      onclick?: () => void;
      close = vi.fn();
      constructor(readonly title: string) {
        shown.push(this);
      }
    },
  );
  return { focus, shown };
}

describe("in the desktop app", () => {
  it("leaves the notification to the shell, whether or not this window is looked at", () => {
    const bridge = { finished: vi.fn(), onOpen: vi.fn() };
    for (const watched of [false, true]) {
      const { shown } = page({ bridge, watched });
      announceFinished(notice, () => undefined);
      expect(shown).toEqual([]);
    }
    expect(bridge.finished.mock.calls).toEqual([[notice], [notice]]);
  });

  it("opens the conversation the shell asks for", () => {
    let ask!: (sessionId: string) => void;
    const stop = vi.fn();
    const onOpen = (listener: typeof ask) => ((ask = listener), stop);
    page({ bridge: { finished: vi.fn(), onOpen } });
    const open = vi.fn();
    const off = onNoticeOpened(open);
    ask("session-1");
    off();
    expect(open.mock.calls).toEqual([["session-1"]]);
    expect(stop).toHaveBeenCalledOnce();
  });
});

describe("without such a shell", () => {
  it("notifies while nobody looks, and a click opens the conversation here", () => {
    const { focus, shown } = page({});
    const open = vi.fn();
    announceFinished(notice, open);
    expect(shown.map(({ title }) => title)).toEqual(["Finished"]);
    expect(open).not.toHaveBeenCalled();
    shown[0]!.onclick!();
    expect(focus).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    expect(() => onNoticeOpened(open)()).not.toThrow();
  });

  it("says nothing to somebody who is looking", () => {
    const { shown } = page({ watched: true });
    announceFinished(notice, () => undefined);
    expect(shown).toEqual([]);
  });

  it("goes on when the platform refuses", () => {
    page({});
    vi.stubGlobal("Notification", function refuse() {
      throw new TypeError("not here");
    });
    expect(() => announceFinished(notice, () => undefined)).not.toThrow();
  });
});
