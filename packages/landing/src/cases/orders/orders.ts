/**
 * The system under test: an old order system that exports one order at a time, and the new bulk
 * export built on it. Every round of the report ran one state of this code, which is this code with
 * the corrections made so far (`Fix`); what was there before each of them still stands beside it.
 */

export interface Order {
  id: string;
  date: string;
  customer: string;
  /** Price in the currency's unit, and how many. */
  lines: readonly (readonly [price: number, count: number])[];
  status: string;
}

export type Fix = "quotes" | "fields" | "cents" | "empty" | "rows";
export type Fixes = ReadonlySet<Fix>;

/** What the old system keeps between two calls. */
export interface System {
  orders: readonly Order[];
  fixes: Fixes;
  rows: string[];
}
export const start = (orders: readonly Order[], fixes: Fixes): System => ({
  orders,
  fixes,
  rows: [],
});

const OLD_FIELDS = ["id", "date", "customer", "total", "status"] as const;
const NEW_FIELDS = ["id", "customer", "date", "status", "total"] as const;
const fieldsOf = (fixes: Fixes) => (fixes.has("fields") ? OLD_FIELDS : NEW_FIELDS);

const quoted = (text: string) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
const plain = (text: string) => text;

const inCents = (lines: Order["lines"]) =>
  (lines.reduce((sum, [price, count]) => sum + Math.round(price * 100) * count, 0) / 100).toFixed(
    2,
  );
const inFloats = (lines: Order["lines"]) =>
  String(lines.reduce((sum, [price, count]) => sum + price * count, 0));

function rowOf(order: Order, fixes: Fixes): string {
  const total = (fixes.has("cents") ? inCents : inFloats)(order.lines);
  const cell = fixes.has("quotes") ? quoted : plain;
  return fieldsOf(fixes)
    .map((field) => cell(field === "total" ? total : order[field]))
    .join(",");
}

/** The old call: one order. */
export function exportOne(system: System, id: string): string {
  const order = system.orders.find((one) => one.id === id);
  if (!order) throw new Error(`unknown order ${id}`);
  return `${fieldsOf(system.fixes).join(",")}\n${rowOf(order, system.fixes)}`;
}

/**
 * The new call: many orders. It gives way after every row, as the real one does while it reads the
 * next order, so that two of them can run into each other.
 */
export function* exportMany(system: System, ids: readonly string[]): Generator<void, string> {
  const { fixes } = system;
  if (ids.length === 0) return fixes.has("empty") ? fieldsOf(fixes).join(",") : "";
  const rows = fixes.has("rows") ? [] : system.rows;
  rows.length = 0;
  rows.push(fieldsOf(fixes).join(","));
  for (const order of system.orders) {
    if (!ids.includes(order.id)) continue;
    rows.push(rowOf(order, fixes));
    yield;
  }
  return rows.join("\n");
}

/** What each correction changed in the code, as its diff shows it. */
export const CHANGES: Record<
  Fix,
  { file: string; line: number; before: string[]; after: string[] }
> = {
  quotes: {
    file: "export/csv.ts",
    line: 12,
    before: ["const cell = (text) => text;"],
    after: [
      "const cell = (text) =>",
      '  /[",\\n]/.test(text)',
      '    ? `"${text.replaceAll(\'"\', \'""\')}"`',
      "    : text;",
    ],
  },
  fields: {
    file: "export/fields.ts",
    line: 3,
    before: ['const FIELDS = ["id", "customer", "date", "status", "total"];'],
    after: ['const FIELDS = ["id", "date", "customer", "total", "status"];'],
  },
  cents: {
    file: "export/total.ts",
    line: 5,
    before: ["sum + price * count"],
    after: ["sum + Math.round(price * 100) * count", "// (sum / 100).toFixed(2)"],
  },
  empty: {
    file: "export/bulk.ts",
    line: 8,
    before: ['if (ids.length === 0) return "";'],
    after: ["if (ids.length === 0) return header;"],
  },
  rows: {
    file: "export/bulk.ts",
    line: 11,
    before: ["const rows = system.rows;"],
    after: ["const rows = [];"],
  },
};
