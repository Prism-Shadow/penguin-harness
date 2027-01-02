import { describe, expect, it } from "vitest";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { replyKeys } from "../chat/reply-keys";

const item = (kind: string, id: number, atMs?: number) =>
  ({ kind, id, ...(atMs !== undefined ? { atMs } : {}) }) as unknown as ChatItem;

const conversation = (first: number) => [
  item("user_text", first, 1000),
  item("user_image", first + 1, 1001),
  item("assistant_text", first + 2),
  item("user_steering", first + 3, 1500),
  item("assistant_text", first + 4),
  item("user_text", first + 5, 2000),
  item("assistant_text", first + 6),
];

describe("the name of a reply", () => {
  it("is one for each reply and does not depend on the ids of this page or on what is loaded", () => {
    const all = [...replyKeys(conversation(1), "s").values()];
    expect(new Set(all).size).toBe(3);
    expect([...replyKeys(conversation(50), "s").values()]).toEqual(all);
    expect([...replyKeys(conversation(1).slice(5), "s").values()]).toEqual(all.slice(2));
  });

  it("differs between conversations", () => {
    expect(replyKeys(conversation(1), "a").get(3)).not.toBe(replyKeys(conversation(1), "b").get(3));
  });
});
