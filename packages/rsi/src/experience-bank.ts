/**
 * The experience bank: append-only lessons a loop learns from its evaluations, deduplicated
 * by their rsi-experience-v1 content hash so reflecting twice on the same failure banks once.
 */
import { experienceId } from "./canonical.js";
import type { ExperienceEntry } from "./types.js";

export interface ExperienceBankJson {
  entries: ExperienceEntry[];
}

/** Stored entries are private: every entry crossing the boundary is a fresh copy. */
function copyEntry(entry: ExperienceEntry): ExperienceEntry {
  return { ...entry };
}

export class ExperienceBank {
  private readonly entries: ExperienceEntry[] = [];

  /** Appends a lesson unless its content was banked before; returns a copy either way. */
  async append(
    content: Pick<ExperienceEntry, "text" | "agent_state_version" | "benchmark_id">,
  ): Promise<ExperienceEntry> {
    // Identity and storage use only the three content fields: an extra field a caller
    // attached (an old id, say) never changes the hash or leaks into the stored entry.
    const fields = {
      text: content.text,
      agent_state_version: content.agent_state_version,
      benchmark_id: content.benchmark_id,
    };
    const id = await experienceId(fields);
    const existing = this.entries.find((entry) => entry.id === id);
    if (existing) return copyEntry(existing);
    const entry: ExperienceEntry = { id, ...fields };
    this.entries.push(entry);
    return copyEntry(entry);
  }

  /** The lessons in the order they were banked, as copies. */
  list(): readonly ExperienceEntry[] {
    return this.entries.map(copyEntry);
  }

  toJSON(): ExperienceBankJson {
    return { entries: this.entries.map(copyEntry) };
  }

  static fromJSON(json: ExperienceBankJson): ExperienceBank {
    const bank = new ExperienceBank();
    for (const entry of json.entries) {
      if (bank.entries.some((existing) => existing.id === entry.id)) continue;
      bank.entries.push(copyEntry(entry));
    }
    return bank;
  }
}
