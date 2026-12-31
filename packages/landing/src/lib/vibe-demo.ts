/**
 * The Harness OS section's demo (sections/harness-os.tsx) as plain state: a small game made by one
 * sentence and changed, in place, by the next. The game keeps running and keeps its score while a
 * change is made and after it.
 */
export type Ask = "make" | "gold" | "night" | "day";

/** The ice holes the fish come up in. */
export const HOLES = 6;

export interface Demo {
  /** The version on screen; 0 before there is an app. */
  version: number;
  /** The sentence being worked on. */
  building: Ask | null;
  /** The sentences sent so far, oldest first. */
  asked: readonly Ask[];
  /** From the second version on, every third fish is golden. */
  golden: boolean;
  night: boolean;
  score: number;
  /** The latest catch: where, what it was worth, and which catch it was. */
  caught: { hole: number; points: number; count: number } | null;
  /** Where the fish is, counted up with every fish that came up. */
  fish: { hole: number; count: number };
}

export const NEW_DEMO: Demo = {
  version: 0,
  building: null,
  asked: [],
  golden: false,
  night: false,
  score: 0,
  caught: null,
  fish: { hole: 1, count: 1 },
};

/** The demo with both changes made: what a still picture shows. */
export const FINISHED_DEMO: Demo = {
  ...NEW_DEMO,
  version: 2,
  asked: ["make", "gold"],
  golden: true,
  score: 12,
  fish: { hole: 4, count: 3 },
};

/** The sentence the demo suggests next. */
export function nextAsk(demo: Demo): Ask {
  if (demo.asked.length === 0) return "make";
  if (!demo.asked.includes("gold")) return "gold";
  return demo.night ? "day" : "night";
}

export const isGolden = (demo: Demo) => demo.golden && demo.fish.count % 3 === 0;

export type Move =
  | { type: "ask" }
  | { type: "built" }
  | { type: "swim"; by: number }
  | { type: "catch"; hole: number }
  /** To the end of the demo at once, for a page where nothing plays. */
  | { type: "finish" };

/** The fish leaves for a hole other than its own. */
const swim = ({ hole, count }: Demo["fish"], by: number): Demo["fish"] => ({
  hole: (hole + 1 + (Math.abs(by) % (HOLES - 1))) % HOLES,
  count: count + 1,
});

export function play(demo: Demo, move: Move): Demo {
  switch (move.type) {
    case "ask": {
      if (demo.building !== null) return demo;
      const ask = nextAsk(demo);
      return { ...demo, building: ask, asked: [...demo.asked, ask] };
    }
    case "built": {
      const ask = demo.building;
      if (ask === null) return demo;
      return {
        ...demo,
        building: null,
        version: demo.version + 1,
        golden: demo.golden || ask === "gold",
        night: ask === "night" || (demo.night && ask !== "day"),
        // The golden fish is the next one up, so the change is there to see at once.
        fish: ask === "gold" ? { ...demo.fish, count: 3 } : demo.fish,
      };
    }
    case "finish":
      return FINISHED_DEMO;
    case "swim":
      return demo.version === 0 ? demo : { ...demo, fish: swim(demo.fish, move.by) };
    case "catch": {
      if (demo.version === 0 || move.hole !== demo.fish.hole) return demo;
      const points = isGolden(demo) ? 5 : 1;
      return {
        ...demo,
        score: demo.score + points,
        caught: { hole: move.hole, points, count: (demo.caught?.count ?? 0) + 1 },
        // A step that depends on the score alone: a catch moves the fish on without chance.
        fish: swim(demo.fish, demo.score + demo.fish.count),
      };
    }
  }
}
