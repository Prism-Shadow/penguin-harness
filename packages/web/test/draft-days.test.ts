/**
 * Whole days with drafts, against the server's own rule (helpers/draft-days.ts): no word is lost,
 * none comes back once it was sent or taken away, and none stands twice.
 *
 * - Given one window, and given two and a phone, from a new account and from one that was used for
 *   weeks with the version before, then every day ends without a fault: also when the server is away
 *   for a while, refuses a message, or its answer to one gets lost.
 * - Given they type on while the page changes to the conversation a first message began, and leave it
 *   and come back, then no word is torn or doubled either.
 *
 * Known, and not played in a hurry: New chat parks a draft on one device, and within that second the
 * other one, which still shows it in New chat's box, sends it. Then it is sent, and parked as well.
 *
 * `DRAFT_DAYS=60` plays so many of each; `DRAFT_DAY=<seed>` tells one act by act.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildPage, day, type Act } from "./helpers/draft-days";

const DAYS = Number(process.env.DRAFT_DAYS ?? 8);
const ONE = process.env.DRAFT_DAY;
const split = (kinds: string) => [...kinds] as Act[];
const ONE_WINDOW = split("ttttpponssxxedrk");
const DEVICES = split("ttttpponssxxedrkww");

describe("a day with drafts", () => {
  let page: Awaited<ReturnType<typeof buildPage>>;
  beforeAll(async () => {
    page = await buildPage();
  });

  it.each([
    { what: "in one window", kinds: ONE_WINDOW, isUsed: false },
    { what: "in one window, on a used account", kinds: ONE_WINDOW, isUsed: true },
    { what: "on several devices", kinds: DEVICES, isUsed: false },
    { what: "on several devices, on a used account", kinds: DEVICES, isUsed: true },
    { what: "in one window, the server away", kinds: [...ONE_WINDOW, "R" as Act], isUsed: false },
    { what: "on several devices, in a hurry", kinds: split("ttttonssxxedrkWWW"), isUsed: true },
    { what: "on several devices, saves slow", kinds: split("ttttpponsssxxedrkwwLL"), isUsed: true },
    { what: "typing on over a first message", kinds: split("ttccccbbnnpoerk"), isUsed: false },
    { what: "the same on several devices", kinds: split("ttccccbbnnpoerkww"), isUsed: true },
    { what: "on several devices, the server away", kinds: [...DEVICES, "R" as Act], isUsed: true },
  ])(
    "$what",
    async ({ kinds, isUsed }) => {
      const options = { acts: 60, kinds, isUsed };
      if (ONE !== undefined) {
        const say = (...line: unknown[]) => void process.stdout.write(`${line.join(" ")}\n`);
        expect(await day(page, Number(ONE), options, say)).toBeNull();
        return;
      }
      const bad: object[] = [];
      for (let seed = 1; seed <= DAYS; seed += 1) {
        const faults = await day(page, seed, options);
        if (faults !== null) bad.push({ seed, ...faults });
      }
      expect(bad).toEqual([]);
    },
    600_000,
  );
});
