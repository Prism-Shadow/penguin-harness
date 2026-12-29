/**
 * The Session runtime's in-memory state, held apart from the logic that works on it.
 *
 * Everything a SessionManager remembers between two calls lives here and nowhere else: the
 * manager's own fields of the same names point at these, so its logic reads and writes them
 * exactly as it did when it owned them. The component holds data only — no method here
 * decides anything.
 *
 * What is NOT here was never the manager's to hold: the Trace and the `sessions` rows are on
 * disk, and the database, the channel hub and the auth state belong to the process.
 */
import { Component } from "@prismshadow/penguin-core/kernel";
import type { AgentState, OwedRow, RunStarter, RuntimeEntry } from "../session.js";
import { LiveTailTracker } from "./live-tail.js";
import type { LiveTail } from "./live-tail.js";

@Component()
export class AgentStateStore implements AgentState {
  /** The active table: one entry per loaded runtime Session. */
  readonly entries = new Map<string, RuntimeEntry>();
  /** Each registered subagent Session's root Session (see SessionManager.rootSessionOf). */
  readonly childRoots = new Map<string, string>();
  /** Per-Session mutex chains (see SessionManager.withLock). */
  readonly locks = new Map<string, Promise<unknown>>();
  /** Agents currently being deleted (key = agentKey). */
  readonly deletingAgents = new Set<string>();
  /** Sessions currently being deleted. */
  readonly deletingSessions = new Set<string>();
  /** Per-Agent config generation (key = agentKey). */
  readonly agentGenerations = new Map<string, number>();
  /** Rows of kept messages whose last change could not be written, as they should be (see SessionManager.updateQueued). */
  readonly owedRows = new Map<string, OwedRow>();
  /** Open streaming fragments of running sessions, and their current run's records. */
  readonly liveTail: LiveTail = new LiveTailTracker();
  /** The generation working on this state right now (see AgentState.current). */
  current: RunStarter | null = null;
}
