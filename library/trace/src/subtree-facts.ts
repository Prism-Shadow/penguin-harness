/**
 * What a subagent's subtree of Traces adds up to, kept between history reads while none of its
 * files changes size: the token and time aggregate the window scanner seeds its priors with, and
 * the size the subtree serializes to when a page expands it. A long conversation's page reads
 * would otherwise read every child's Trace again on every request — issue #2197's conversation
 * named fourteen children holding ~677 MB between them.
 *
 * A fact is keyed by the depth it was read at and the child's Session id (the depth cap shapes
 * what a subtree expands to). It holds the child's own files as `index:size` and the children
 * its pointers name; a reader checks the child's files and each named child's fact before it
 * trusts one, so a subtree is never read again unless one of its files changed.
 */
import type { ChildAggregate } from "./message-window.js";

/** The two forms a page serializes records in: whole (`/messages`) or folded (the history stream). */
export type ServedForm = "whole" | "elided";

export interface SubtreeFact {
  /** The child's own Trace files, `agentId|index:size,…`; "" when it has none. */
  files: string;
  /** The children the child's own pointers name, in Trace order. */
  children: string[];
  /** The subtree's aggregate (message-window.ts ChildAggregate); null when it has no records. */
  agg: ChildAggregate | null;
  /**
   * The subtree's records expanded and serialized, per form: `exact`, or a sum that had already
   * passed the limit it was measured against when measuring stopped (the size is at least `n`).
   */
  bytes: Partial<Record<ServedForm, { n: number; exact: boolean }>>;
}

/** Facts kept at most: an entry is a few hundred bytes, and a reader re-reads what fell out. */
const MAX_FACTS = 4096;

export class SubtreeFacts {
  readonly #facts = new Map<string, SubtreeFact>();

  static key(depth: number, sessionId: string): string {
    return `${depth}:${sessionId}`;
  }

  get(key: string): SubtreeFact | undefined {
    const fact = this.#facts.get(key);
    if (fact !== undefined) {
      // Most recently used last, so the oldest goes first.
      this.#facts.delete(key);
      this.#facts.set(key, fact);
    }
    return fact;
  }

  set(key: string, fact: SubtreeFact): void {
    this.#facts.delete(key);
    this.#facts.set(key, fact);
    while (this.#facts.size > MAX_FACTS) {
      const oldest = this.#facts.keys().next().value as string;
      this.#facts.delete(oldest);
    }
  }
}
