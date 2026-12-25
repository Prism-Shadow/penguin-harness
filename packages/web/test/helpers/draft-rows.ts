import type { DraftRows, DraftStateRow, DraftTable } from "@prismshadow/penguin-library-auth";

/** One user's drafts as the database keeps them (library/auth's UserDraftsRepo), in memory. */
export class Rows implements DraftRows {
  readonly tables: Record<DraftTable, Map<string, string>> = {
    drafts: new Map(),
    parked: new Map(),
  };
  private readonly known = new Map<string, DraftStateRow>();
  get = (table: DraftTable, key: string) => this.tables[table].get(key) ?? null;
  list = (table: DraftTable, prefix = "") =>
    [...this.tables[table]]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, valueJson]) => ({ key, valueJson }));
  sizes = () =>
    (["drafts", "parked"] as const).flatMap((table) =>
      this.list(table).map(({ key, valueJson }) => ({ table, key, chars: valueJson.length })),
    );
  put = (table: DraftTable, key: string, _owner: unknown, json: string) =>
    void this.tables[table].set(key, json);
  remove = (table: DraftTable, key: string) => void this.tables[table].delete(key);
  state = (key: string) => this.known.get(key) ?? null;
  states = () => [...this.known].map(([key, state]) => ({ key, ...state }));
  putState = (key: string, state: DraftStateRow) => void this.known.set(key, state);
  removeState = (key: string) => void this.known.delete(key);
  /** Remembers everything as it is now; what it returns puts that back. */
  copy(): () => void {
    const all: Map<string, unknown>[] = [this.tables.drafts, this.tables.parked, this.known];
    const kept = all.map((map) => [...map]);
    return () =>
      all.forEach((map, i) => {
        map.clear();
        for (const [key, value] of kept[i]!) map.set(key, value);
      });
  }
}
