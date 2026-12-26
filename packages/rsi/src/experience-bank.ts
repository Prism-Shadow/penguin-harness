/**
 * The experience bank: append-only lessons a loop learns from its evaluations, deduplicated
 * by their rsi-experience-v1 content hash so reflecting twice on the same failure banks once.
 */
import { experienceId } from "./canonical.js";
import type { ExperienceEntry } from "./types.js";

export interface ExperienceBankJson {
  entries: ExperienceEntry[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Stored entries are private: every entry crossing the boundary is a fresh copy. */
function copyEntry(entry: ExperienceEntry): ExperienceEntry {
  return {
    id: entry.id,
    text: entry.text,
    agent_state_version: entry.agent_state_version,
    benchmark_id: entry.benchmark_id,
  };
}

function validateContent(
  content: unknown,
): Pick<ExperienceEntry, "text" | "agent_state_version" | "benchmark_id"> {
  if (!isPlainObject(content)) throw new TypeError("experience entry must be an object");
  const { text, agent_state_version, benchmark_id } = content;
  if (typeof text !== "string") throw new TypeError("experience text must be a string");
  if (agent_state_version !== null && typeof agent_state_version !== "string") {
    throw new TypeError("experience agent_state_version must be a string or null");
  }
  if (benchmark_id !== null && typeof benchmark_id !== "string") {
    throw new TypeError("experience benchmark_id must be a string or null");
  }
  return { text, agent_state_version, benchmark_id };
}

export class ExperienceBank {
  private readonly entries: ExperienceEntry[] = [];

  /** Appends a lesson unless its content was banked before; returns a copy either way. */
  async append(
    content: Pick<ExperienceEntry, "text" | "agent_state_version" | "benchmark_id">,
  ): Promise<ExperienceEntry> {
    // Identity and storage use only the three content fields: an extra field a caller
    // attached (an old id, say) never changes the hash or leaks into the stored entry.
    const fields = validateContent(content);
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
    if (!isPlainObject(json)) {
      throw new TypeError("invalid experience bank JSON");
    }
    const { entries } = json;
    if (!Array.isArray(entries)) {
      throw new TypeError("invalid experience bank JSON");
    }
    const bank = new ExperienceBank();
    for (const raw of entries) {
      if (!isPlainObject(raw)) {
        throw new TypeError("experience entry id must be a non-empty string");
      }
      const { id } = raw;
      if (typeof id !== "string" || !id) {
        throw new TypeError("experience entry id must be a non-empty string");
      }
      const fields = validateContent(raw);
      if (bank.entries.some((existing) => existing.id === id)) continue;
      bank.entries.push({ id, ...fields });
    }
    return bank;
  }
}
