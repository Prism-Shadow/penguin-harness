import { describe, expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { ReplyTextService, plainReplyRecords, type ReplyPlainText } from "../src/reply-text.js";

const partial = (event_type: string, text: string, origin?: string[]) =>
  ({
    type: "model_msg",
    timestamp: "2026-12-30T00:00:00Z",
    payload: { type: "partial_text", role: "assistant", event_type, text },
    ...(origin ? { origin } : {}),
  }) as unknown as AmspRecord;
const textOf = (record: AmspRecord) => (record.payload as { text: string }).text;

/** A contributed language in which a word in square brackets is a block. */
const brackets: ReplyPlainText = {
  stream() {
    let held = "";
    return {
      push(delta) {
        held += delta;
        const open = held.lastIndexOf("[");
        const cut = open >= 0 && !held.includes("]", open) ? open : held.length;
        const out = held.slice(0, cut).replace(/\[(\w+)\]/g, "<$1>");
        held = held.slice(cut);
        return out;
      },
      end: () => held,
    };
  },
};

describe("a reply as text on the server", () => {
  it("is read by the contributed language, and by the host's own rule without one", () => {
    expect(new ReplyTextService(brackets).plain("a [b] c")).toBe("a <b> c");
    expect(new ReplyTextService(undefined).plain("Rain.\n<Card>\nSun.\n</Card>")).toBe(
      "Rain.\n\nSun.\n\n",
    );
  });

  it("says in the reply's own language that something is missing", () => {
    const host = new ReplyTextService(undefined);
    expect(host.plain('Rain.\n<Stat value="3" />')).toBe(
      "Rain.\n\n(Part of this reply needs a plugin to be shown.)",
    );
    expect(host.plain('下雨。\n<Stat value="3" />')).toContain("需要相应插件");
  });
});

describe("a reader's records with replies as text", () => {
  it("holds a block until it is whole and gives everything by the end of the reply", () => {
    const rewrite = plainReplyRecords(new ReplyTextService(brackets));
    const out = [
      partial("start", ""),
      partial("delta", "a [b"),
      partial("delta", "c] d [e"),
      partial("stop", ""),
    ].map((record) => textOf(rewrite(record)));
    expect(out).toEqual(["", "a ", "<bc> d ", "[e"]);
  });

  it("keeps the replies of a Session and its subagents apart", () => {
    const rewrite = plainReplyRecords(new ReplyTextService(brackets));
    rewrite(partial("start", "[x"));
    expect(textOf(rewrite(partial("start", "sub", ["child"])))).toBe("sub");
    expect(textOf(rewrite(partial("delta", "]")))).toBe("<x>");
  });

  it("leaves every other record as it is", () => {
    const rewrite = plainReplyRecords(new ReplyTextService(brackets));
    const user = {
      type: "model_msg",
      timestamp: "2026-12-30T00:00:00Z",
      payload: { type: "text", role: "user", text: "[b]" },
    } as unknown as AmspRecord;
    expect(rewrite(user)).toBe(user);
  });
});
