/**
 * Pure table-field resolution helpers for plugin configuration schemas (`resolveTable`).
 * Kept separate from `./config.ts` so consumers reading table rows do not pull in
 * `PluginConfigProvider`, `PluginConfigStore`, or the plugin host.
 */
import type {
  PluginConfigField,
  PluginConfigTableColumn,
  PluginConfigTableRow,
} from "./types.js";

/** A table row's id: what its stored cells are keyed by. */
export const ROW_ID = /^[a-z][a-z0-9-]*$/;

/** Where an `extensible` table stores its added rows and its row order: never a row id. */
export const TABLE_ADDED = "$added";
export const TABLE_ORDER = "$order";

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Whether a value is of a table column's type. */
export function cellFits(column: PluginConfigTableColumn, value: unknown): boolean {
  if (column.type === "boolean") return typeof value === "boolean";
  if (column.type === "enum") {
    return typeof value === "string" && (column.options ?? []).some((o) => o.value === value);
  }
  return typeof value === "string";
}

export function addedRowsOf(field: PluginConfigField, raw: unknown): PluginConfigTableRow[] {
  if (field.extensible === undefined || !isRecord(raw)) return [];
  const declared = new Set((field.rows ?? []).map((r) => r.id));
  const rows: PluginConfigTableRow[] = [];
  for (const [id, cells] of Object.entries(raw)) {
    if (!ROW_ID.test(id) || declared.has(id) || !isRecord(cells)) continue;
    const columns = field.columns ?? [];
    if (!columns.every((c) => cellFits(c, cells[c.name]))) continue;
    rows.push({
      id,
      values: Object.fromEntries(columns.map((c) => [c.name, cells[c.name] as string | boolean])),
      added: true,
    });
  }
  return rows;
}

function inStoredOrder(rows: PluginConfigTableRow[], raw: unknown): PluginConfigTableRow[] {
  if (!Array.isArray(raw)) return rows;
  const rank = new Map<string, number>();
  for (const id of raw) if (typeof id === "string" && !rank.has(id)) rank.set(id, rank.size);
  return rows
    .map((row, i) => ({ row, at: rank.get(row.id) ?? rank.size + i }))
    .sort((a, b) => a.at - b.at)
    .map(({ row }) => row);
}

function declaredRowsOf(
  field: PluginConfigField,
  cells: Record<string, unknown>,
): PluginConfigTableRow[] {
  return (field.rows ?? []).map((row) => {
    const own = isRecord(cells[row.id]) ? (cells[row.id] as Record<string, unknown>) : {};
    const values = { ...row.values };
    for (const column of field.columns ?? []) {
      const v = own[column.name];
      if (row.locked?.includes(column.name)) continue;
      if (v !== undefined && cellFits(column, v)) values[column.name] = v as string | boolean;
    }
    const zh = Object.entries(row.valuesZh ?? {}).filter(
      ([name]) => values[name] === row.values[name],
    );
    const { valuesZh: _declared, ...rest } = row;
    return { ...rest, values, ...(zh.length > 0 ? { valuesZh: Object.fromEntries(zh) } : {}) };
  });
}

/**
 * A `table` field as read: every declared row with the stored cells laid over the declared
 * ones (never a locked cell's: a hand-edited document cannot remap one), then — in an `extensible`
 * table — the rows added to it, all in the stored order. A cell a save changed drops its Chinese
 * text — the name an administrator gave is the name in every language. Stored rows the table
 * neither declares nor added are left out.
 */
export function resolveTable(field: PluginConfigField, stored: unknown): PluginConfigTableRow[] {
  const cells = isRecord(stored) ? stored : {};
  const declared = declaredRowsOf(field, cells);
  if (field.extensible === undefined) return declared;
  return inStoredOrder(
    [...declared, ...addedRowsOf(field, cells[TABLE_ADDED])],
    cells[TABLE_ORDER],
  );
}
