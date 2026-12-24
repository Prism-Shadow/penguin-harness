// @vitest-environment jsdom
/**
 * Whole days in the channels of a company, on the page's own hook: a person writes in three of them,
 * sends, and goes to another one before the answer is in; the next message often begins like the
 * last. The page is loaded again at times, also with a message on its way.
 *
 * - Given any order of these, then each channel's draft holds what was written there and not sent,
 *   whatever becomes of a message to another channel.
 */
import { createElement as h, useEffect, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { draftWorld, mountInWorld } from "@prismshadow/penguin-web/test-helpers/draft-world";
import { channelDraftKey, useChannelDraft } from "../company/channel-draft";

const CHANNELS = ["a", "b", "c"] as const;
type Channel = (typeof CHANNELS)[number];
const keyOf = (channel: Channel) => channelDraftKey(ADMIN_ME.user.userId, "p", "o", channel);
const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  vi.unstubAllGlobals();
});

/** The page and what its box shows, as the composer starts it anew in each channel. */
async function open(at: Channel) {
  const page = { at, text: "", box: {}, draft: null! as ReturnType<typeof useChannelDraft> };
  let show: (channel: Channel) => void;
  const Page = () => {
    const [channel, setChannel] = useState<Channel>(at);
    const draft = useChannelDraft("p", "o", channel);
    show = setChannel;
    page.draft = draft;
    useEffect(() => {
      page.text = draft.initial;
      page.box = draft.outside;
      draft.outside.attach((text) => {
        page.text = text;
        return true;
      });
    }, [draft.key, draft.initial, draft.outside]);
    return null;
  };
  await mountInWorld(h(Page));
  await waitFor(() => page.draft !== null);
  const go = (channel: Channel) => {
    page.at = channel;
    return run(() => show(channel));
  };
  return { page, go };
}

async function day(seed: number): Promise<object | null> {
  let state = seed * 7919 + 13;
  const chance = () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(chance() * list.length)]!;

  draftWorld();
  let { page, go } = await open("a");
  const unsent = { a: [], b: [], c: [] } as Record<Channel, string[]>;
  const underWay: { channel: Channel; words: string[]; box: object; discard: () => void }[] = [];
  const done: string[] = [];
  for (let i = 0; i < 40; i += 1) {
    const act = pick([..."tttsssaagggr"]);
    const { at } = page;
    const isWaiting = underWay.some(({ channel }) => channel === at);
    // The box a message is leaving takes no keys; the one that opens when the person comes back does.
    const isShut = underWay.some(({ box }) => box === page.box);
    if (act === "t" && !isShut) {
      const said = chance() < 0.6 ? ["fix", "the", `w${i}`] : [`w${i}`];
      unsent[at].push(...said);
      page.text = [page.text, ...said].filter(Boolean).join(" ");
      await run(() => page.draft.onTextChange(page.text));
    } else if (act === "s" && !isWaiting && page.text !== "") {
      const { draft } = page;
      const words = wordsOf(page.text);
      underWay.push({ channel: at, words, box: page.box, discard: draft.discard });
      await run(() => void draft.leave());
    } else if (act === "a" && underWay.length > 0) {
      const { channel, words, box, discard } = underWay.shift()!;
      if (chance() < 0.8) {
        unsent[channel].splice(0, words.length);
        if (box === page.box) page.text = "";
        await run(discard);
      }
    } else if (act === "g") await go(pick(CHANNELS));
    else if (act === "r") {
      // Nobody is left to hear the answers.
      underWay.length = 0;
      await unmountAll();
      ({ page, go } = await open(at));
    } else continue;
    // Another window writes: every box looks at what is stored.
    if (chance() < 0.3)
      await run(() => {
        for (const channel of CHANNELS)
          window.dispatchEvent(new StorageEvent("storage", { key: keyOf(channel) }));
      });
    done.push(act + page.at);
  }
  await unmountAll();
  const stored = CHANNELS.map((channel) => {
    const { text = "" } = JSON.parse(localStorage.getItem(keyOf(channel)) ?? "{}");
    return [channel, wordsOf(text).join(" ")];
  });
  const expected = CHANNELS.map((channel) => [channel, unsent[channel].join(" ")]);
  localStorage.clear();
  if (JSON.stringify(stored) === JSON.stringify(expected)) return null;
  return { seed, stored, expected, acts: done.join(" ") };
}

it("keeps each channel's draft on any day", async () => {
  const bad: object[] = [];
  for (let seed = 1; seed <= Number(process.env.DRAFT_DAYS ?? 12); seed += 1) {
    const found = await day(seed);
    if (found !== null) bad.push(found);
  }
  expect(bad).toEqual([]);
}, 120_000);
