/**
 * The tests of the report. Each is run many times against a round's code, every time with other
 * orders and another turn of events, drawn from a seed: what fails now and then shows as just that.
 */
import { exportMany, exportOne, start } from "./orders";
import type { Fix, Fixes, Order, System } from "./orders";

/** How often a test is run in one round. */
export const RUNS = 20;

/** What the code may use after each round: one correction a round. */
export const ROUNDS: readonly (readonly Fix[])[] = [
  [],
  ["quotes"],
  ["quotes", "fields"],
  ["quotes", "fields", "cents"],
  ["quotes", "fields", "cents", "empty"],
  ["quotes", "fields", "cents", "empty", "rows"],
];

export type Group = "bulk" | "api" | "stable";
export type TestId =
  | "match"
  | "comma"
  | "quotes"
  | "cents"
  | "empty"
  | "chosen"
  | "single"
  | "fields"
  | "unknown"
  | "repeat"
  | "together"
  | "large";

/** What a run came to: nothing, or what was wanted and what was there. */
export type Outcome = null | { want: string; got: string };
type Draw = () => number;
type Run = (draw: Draw, fixes: Fixes, lang: Lang) => Outcome;

const draws = (seed: number): Draw => {
  let state = seed * 2654435761;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const one = <T>(draw: Draw, list: readonly T[]) => list[Math.floor(draw() * list.length)]!;

/** Prices that a sum of floating point numbers gets wrong are as common here as anywhere. */
const PRICES = [19.5, 24, 8.25, 120, 36.5];
/** Whose orders they are; a name with a comma, and one with quotation marks. */
const NAMES = {
  zh: {
    firms: ["北区办公室", "样例商店", "示例工作室", "街角门店"],
    comma: (firm: string) => `${firm},二部`,
    quotes: (firm: string) => `"${firm}"总店`,
  },
  en: {
    firms: ["North Office", "Blue Shop", "Sample Studio", "Main Street Store"],
    comma: (firm: string) => `${firm}, Inc.`,
    quotes: (firm: string) => `The "${firm}"`,
  },
};
export type Lang = keyof typeof NAMES;
const STATES = ["paid", "sent", "open"];

const makeOrders = (draw: Draw, count: number, change: Partial<Order> = {}): Order[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `A${1001 + i}`,
    date: `2026-0${1 + Math.floor(draw() * 9)}-1${Math.floor(draw() * 10)}`,
    customer: one(draw, NAMES.en.firms),
    lines: Array.from(
      { length: 1 + Math.floor(draw() * 3) },
      () => [one(draw, PRICES), 2] as const,
    ),
    status: one(draw, STATES),
    ...change,
  }));

const all = (run: Generator<void, string>): string => {
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
};
const bulk = (system: System, ids = system.orders.map(({ id }) => id)) =>
  all(exportMany(system, ids));
const same = (want: string, got: string): Outcome => (want === got ? null : { want, got });

/** A file read back as a spreadsheet reads it. */
function read(csv: string): string[][] {
  const rows: string[][] = [[""]];
  let open = false;
  for (let i = 0; i < csv.length; i += 1) {
    const sign = csv[i]!;
    const row = rows.at(-1)!;
    if (open && sign === '"' && csv[i + 1] === '"') {
      row[row.length - 1] += '"';
      i += 1;
    } else if (sign === '"') open = !open;
    else if (sign === "," && !open) row.push("");
    else if (sign === "\n" && !open) rows.push([""]);
    else row[row.length - 1] += sign;
  }
  return rows;
}
const column = (csv: string, name: string) => {
  const [head, ...rows] = read(csv);
  return rows.map((row) => row[head!.indexOf(name)] ?? "");
};

const RUN: Record<TestId, Run> = {
  match: (draw, fixes) => {
    const system = start(makeOrders(draw, 4), fixes);
    return same(
      system.orders.map(({ id }) => id).join("\n"),
      column(bulk(system), "id").join("\n"),
    );
  },
  comma: (draw, fixes, lang) => {
    const name = NAMES[lang].comma(one(draw, NAMES[lang].firms));
    return same(
      name,
      column(bulk(start(makeOrders(draw, 1, { customer: name }), fixes)), "customer")[0]!,
    );
  },
  quotes: (draw, fixes, lang) => {
    const name = NAMES[lang].quotes(one(draw, NAMES[lang].firms));
    return same(
      name,
      column(bulk(start(makeOrders(draw, 1, { customer: name }), fixes)), "customer")[0]!,
    );
  },
  cents: (_, fixes) => {
    const orders = makeOrders(() => 0, 1, {
      lines: [
        [0.1, 3],
        [19.9, 1],
      ],
    });
    return same("20.20", column(bulk(start(orders, fixes)), "total")[0]!);
  },
  empty: (draw, fixes) => {
    const system = start(makeOrders(draw, 3), fixes);
    return same(bulk(system).split("\n")[0]!, bulk(system, []));
  },
  chosen: (draw, fixes) => {
    const system = start(makeOrders(draw, 8), fixes);
    const ids = system.orders.filter(() => draw() > 0.5).map(({ id }) => id);
    return ids.length ? same(ids.join("\n"), column(bulk(system, ids), "id").join("\n")) : null;
  },
  single: (draw, fixes) => {
    const system = start(makeOrders(draw, 5), fixes);
    const order = one(draw, system.orders);
    return same(order.status, column(exportOne(system, order.id), "status")[0]!);
  },
  fields: (draw, fixes) =>
    same(
      "id,date,customer,total,status",
      exportOne(start(makeOrders(draw, 1), fixes), "A1001").split("\n")[0]!,
    ),
  unknown: (draw, fixes) => {
    try {
      return same("unknown order B1", exportOne(start(makeOrders(draw, 2), fixes), "B1"));
    } catch (error) {
      return same("unknown order B1", (error as Error).message);
    }
  },
  repeat: (draw, fixes) => {
    const system = start(makeOrders(draw, 5), fixes);
    return same(bulk(system), bulk(system));
  },
  together: (draw, fixes) => {
    // Two people export at once; whose turn it is next is drawn.
    const system = start(makeOrders(draw, 3), fixes);
    const wanted = [["A1001"], ["A1002", "A1003"]];
    const runs = wanted.map((ids) => exportMany(system, ids));
    const files: (string | undefined)[] = [undefined, undefined];
    while (files.includes(undefined)) {
      const turn = files[0] !== undefined ? 1 : files[1] !== undefined || draw() > 0.2 ? 0 : 1;
      const step = runs[turn]!.next();
      if (step.done) files[turn] = step.value;
    }
    return same(
      wanted.map((ids) => ids.join(" ")).join("\n"),
      files.map((file) => column(file!, "id").join(" ")).join("\n"),
    );
  },
  large: (draw, fixes) => {
    const system = start(makeOrders(draw, 300), fixes);
    return same("300", String(read(bulk(system)).length - 1));
  },
};

/** In the order of the report. */
export const TESTS: readonly { id: TestId; group: Group; fix?: Fix }[] = [
  { id: "match", group: "bulk" },
  { id: "comma", group: "bulk", fix: "quotes" },
  { id: "quotes", group: "bulk", fix: "quotes" },
  { id: "cents", group: "bulk", fix: "cents" },
  { id: "empty", group: "bulk", fix: "empty" },
  { id: "chosen", group: "bulk" },
  { id: "single", group: "api" },
  { id: "fields", group: "api", fix: "fields" },
  { id: "unknown", group: "api" },
  { id: "repeat", group: "stable" },
  { id: "together", group: "stable", fix: "rows" },
  { id: "large", group: "stable" },
];

/**
 * One test in one round: every run of it. `seed` tells one round from the next, and one turn of the
 * whole report from another.
 */
export function runCell(test: TestId, fixes: Fixes, seed: number, lang: Lang): Outcome[] {
  return Array.from({ length: RUNS }, (_, i) => RUN[test](draws(1 + i + seed * RUNS), fixes, lang));
}
