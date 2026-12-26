/**
 * The candidate tree: every agent-state variant a loop tries, as monotonic versions that
 * are never reused (PRFC-0019's learning-slot rule), with parent links for lineage, a
 * current pointer for rollback, and the latest evaluation attached to each version.
 */
import { copyCandidate, copyFiles, copyRecord } from "./copy.js";
import type { Candidate, EvaluationRecord } from "./types.js";

export interface CandidateTreeJson {
  next_version: number;
  current_version: number;
  effective_versions: number[];
  candidates: Candidate[];
  evaluations: Record<string, EvaluationRecord>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

function validateRecordForAttach(record: unknown): asserts record is EvaluationRecord {
  if (!isPlainObject(record)) throw new TypeError("evaluation record must be an object");
  if (!Number.isInteger(record.runs_per_case)) {
    throw new Error("runs_per_case must be an integer");
  }
  if (!Array.isArray(record.per_case) || !Array.isArray(record.failed_runs)) {
    throw new TypeError("evaluation record per_case and failed_runs must be arrays");
  }
  if (
    record.metrics !== null &&
    (!isPlainObject(record.metrics) || !isPlainObject(record.metrics.tokens))
  ) {
    throw new TypeError("evaluation record metrics must be null or an object with tokens");
  }
}

// The gate's promotion path lives outside the class so no public method can advance the
// pointer; the closure registered at construction is the only writer of current/effective.
const gateAccess = new WeakMap<CandidateTree, (version: number) => void>();

/** Package-internal: update() promotes the approved challenger. Not part of the public API. */
export function promoteApproved(tree: CandidateTree, version: number): void {
  const candidate = tree.get(version);
  if (candidate.status === "rejected") throw new Error(`v${version} is rejected`);
  gateAccess.get(tree)!(version);
}

export class CandidateTree {
  private readonly candidates = new Map<number, Candidate>();
  private readonly evaluations = new Map<string, EvaluationRecord>();
  private readonly effective = new Set<number>([1]);
  private nextVersion: number;
  private currentVersion: number;

  constructor(rootFiles: Record<string, string>, note = "root") {
    if (typeof note !== "string") throw new TypeError("note must be a string");
    const files = copyFiles(rootFiles);
    this.nextVersion = 2;
    this.currentVersion = 1;
    this.candidates.set(1, {
      version: 1,
      parent_version: null,
      agent_state_version: "v1",
      files,
      status: "committed",
      note,
      reject_reason: null,
    });
    gateAccess.set(this, (version) => {
      this.currentVersion = version;
      this.effective.add(version);
    });
  }

  /** Adds a child of `parentVersion` as the next version and returns it. */
  commit(parentVersion: number, files: Record<string, string>, note = ""): Candidate {
    if (typeof note !== "string") throw new TypeError("note must be a string");
    const copiedFiles = copyFiles(files);
    this.live(parentVersion);
    const version = this.nextVersion++;
    const candidate: Candidate = {
      version,
      parent_version: parentVersion,
      agent_state_version: `v${version}`,
      files: copiedFiles,
      status: "committed",
      note,
      reject_reason: null,
    };
    this.candidates.set(version, candidate);
    return copyCandidate(candidate);
  }

  /** Marks a version rejected; it stays in the tree and its version is never handed out again. */
  reject(version: number, reason: string): void {
    if (typeof reason !== "string") throw new TypeError("reason must be a string");
    const candidate = this.live(version);
    // The root is the fallback every retreat depends on, so it is never rejected —
    // whether or not it is still current.
    if (version === 1) {
      throw new Error(
        this.currentVersion === 1
          ? "cannot reject the root while it is current"
          : "cannot reject the root",
      );
    }
    // Validate the retreat before mutating: a refusal must never leave the tree without
    // a current version.
    let fallback: number | null = null;
    if (this.currentVersion === version) {
      let parent = candidate.parent_version;
      while (
        parent !== null &&
        (!this.effective.has(parent) || this.live(parent).status === "rejected")
      ) {
        parent = this.live(parent).parent_version;
      }
      if (parent === null) throw new Error(`cannot reject v${version}: no fallback`);
      fallback = parent;
    }
    candidate.status = "rejected";
    candidate.reject_reason = reason;
    if (fallback !== null) this.currentVersion = fallback;
  }

  /**
   * Retreats `current` to the root or a version the gate previously approved. A complete
   * evaluation alone is not enough: a measured candidate the gate never approved must not
   * become current either.
   */
  rollbackTo(version: number): void {
    const candidate = this.live(version);
    if (candidate.status === "rejected") throw new Error(`v${version} is rejected`);
    if (!this.effective.has(version)) throw new Error(`v${version} was never approved`);
    this.currentVersion = version;
  }

  /** The internal live candidate, for mutation and traversal only — never returned publicly. */
  private live(version: number): Candidate {
    if (!isPositiveInteger(version)) throw new Error(`unknown version v${version}`);
    const candidate = this.candidates.get(version);
    if (!candidate) throw new Error(`unknown version v${version}`);
    return candidate;
  }

  get(version: number): Candidate {
    return copyCandidate(this.live(version));
  }

  has(version: number): boolean {
    return isPositiveInteger(version) && this.candidates.has(version);
  }

  current(): Candidate {
    return this.get(this.currentVersion);
  }

  /** The chain from the root to `version`, inclusive, in birth order. */
  lineage(version: number): Candidate[] {
    const chain: Candidate[] = [];
    let node: Candidate | undefined = this.live(version);
    while (node) {
      chain.push(copyCandidate(node));
      node = node.parent_version === null ? undefined : this.live(node.parent_version);
    }
    return chain.reverse();
  }

  attachEvaluation(record: EvaluationRecord): void {
    validateRecordForAttach(record);
    this.versionOf(record.agent_state_version);
    this.evaluations.set(record.agent_state_version, copyRecord(record));
  }

  evaluationOf(version: number): EvaluationRecord | null {
    if (!isPositiveInteger(version)) return null;
    const record = this.evaluations.get(`v${version}`);
    return record ? copyRecord(record) : null;
  }

  /**
   * The committed version with the highest complete score; ties go to the older version.
   * Iterates in version order so a restored tree tie-breaks like a live one.
   * Null until some version has a complete evaluation.
   */
  best(): Candidate | null {
    let best: Candidate | null = null;
    let bestScore = -Infinity;
    for (const version of [...this.candidates.keys()].sort((a, b) => a - b)) {
      const candidate = this.candidates.get(version)!;
      if (candidate.status !== "committed") continue;
      const record = this.evaluations.get(candidate.agent_state_version);
      const metrics = record?.metrics;
      if (
        !record ||
        record.failure_code !== null ||
        record.evaluation_id === null ||
        !metrics ||
        typeof metrics.score !== "number" ||
        !Number.isFinite(metrics.score)
      ) {
        continue;
      }
      if (metrics.score > bestScore) {
        best = candidate;
        bestScore = metrics.score;
      }
    }
    return best ? copyCandidate(best) : null;
  }

  toJSON(): CandidateTreeJson {
    return {
      next_version: this.nextVersion,
      current_version: this.currentVersion,
      effective_versions: [...this.effective].sort((a, b) => a - b),
      candidates: [...this.candidates.values()].map(copyCandidate),
      evaluations: Object.fromEntries(
        [...this.evaluations].map(([key, record]) => [key, copyRecord(record)]),
      ),
    };
  }

  static fromJSON(json: CandidateTreeJson): CandidateTree {
    if (
      !isPlainObject(json) ||
      !Array.isArray(json.candidates) ||
      !Array.isArray(json.effective_versions) ||
      !isPlainObject(json.evaluations)
    ) {
      throw new TypeError("invalid candidate tree JSON");
    }
    const tree = new CandidateTree({});
    tree.candidates.clear();
    let maxVersion = 0;
    for (const candidate of json.candidates) {
      if (!isPlainObject(candidate)) throw new TypeError("candidate must be an object");
      if (!isPositiveInteger(candidate.version)) {
        throw new Error(`not a candidate version: ${candidate.version}`);
      }
      if (tree.candidates.has(candidate.version)) {
        throw new Error(`duplicate candidate version v${candidate.version}`);
      }
      if (candidate.agent_state_version !== `v${candidate.version}`) {
        throw new Error(`v${candidate.version} names ${candidate.agent_state_version}`);
      }
      if (candidate.status !== "committed" && candidate.status !== "rejected") {
        throw new Error(`invalid status for v${candidate.version}: ${String(candidate.status)}`);
      }
      if (typeof candidate.note !== "string") {
        throw new TypeError(`note for v${candidate.version} must be a string`);
      }
      if (candidate.reject_reason !== null && typeof candidate.reject_reason !== "string") {
        throw new TypeError(`reject_reason for v${candidate.version} must be a string or null`);
      }
      const files = copyFiles(candidate.files as Record<string, string>);
      tree.candidates.set(candidate.version, {
        version: candidate.version,
        parent_version: candidate.parent_version as number | null,
        agent_state_version: candidate.agent_state_version,
        files,
        status: candidate.status,
        note: candidate.note,
        reject_reason: candidate.reject_reason,
      });
      maxVersion = Math.max(maxVersion, candidate.version);
    }
    const root = tree.candidates.get(1);
    if (!root) throw new Error("a tree must carry its root v1");
    if (root.status === "rejected") throw new Error("the root cannot be rejected");
    for (const candidate of tree.candidates.values()) {
      if (candidate.version === 1) {
        if (candidate.parent_version !== null) throw new Error("the root has no parent");
      } else if (
        !isPositiveInteger(candidate.parent_version) ||
        !tree.candidates.has(candidate.parent_version)
      ) {
        throw new Error(`v${candidate.version} has no parent in the tree`);
      }
    }
    // Verify parent links form a rooted tree (no self-loops or cycles).
    for (const candidate of tree.candidates.values()) {
      const seen = new Set<number>([candidate.version]);
      let parent = candidate.parent_version;
      while (parent !== null) {
        if (seen.has(parent)) {
          throw new Error(`cycle detected in candidate lineage at v${parent}`);
        }
        seen.add(parent);
        parent = tree.candidates.get(parent)!.parent_version;
      }
    }
    // A persisted next_version below the highest born version would reuse a version.
    if (typeof json.next_version !== "number" || !Number.isInteger(json.next_version)) {
      throw new Error("next_version must be an integer");
    }
    tree.nextVersion = Math.max(json.next_version, maxVersion + 1);
    tree.effective.clear();
    for (const version of json.effective_versions) {
      if (!isPositiveInteger(version) || !tree.candidates.has(version)) {
        throw new Error(`approved version v${version} is not in the tree`);
      }
      tree.effective.add(version);
    }
    if (!tree.effective.has(1)) throw new Error("the root is always approved");
    if (!isPositiveInteger(json.current_version)) {
      throw new Error(`unknown version v${json.current_version}`);
    }
    tree.currentVersion = json.current_version;
    if (tree.get(tree.currentVersion).status === "rejected") {
      throw new Error("the current version is rejected");
    }
    if (!tree.effective.has(tree.currentVersion)) {
      throw new Error("the current version was never approved");
    }
    for (const [key, record] of Object.entries(json.evaluations)) {
      tree.versionOf(key);
      validateRecordForAttach(record);
      if (record.agent_state_version !== key) {
        throw new Error(`evaluation key ${key} does not match ${record.agent_state_version}`);
      }
      tree.evaluations.set(key, copyRecord(record));
    }
    return tree;
  }

  private versionOf(agentStateVersion: string): number {
    if (typeof agentStateVersion !== "string") {
      throw new Error(`not an agent_state_version: ${String(agentStateVersion)}`);
    }
    const match = /^v([1-9]\d*)$/.exec(agentStateVersion);
    if (!match) throw new Error(`not an agent_state_version: ${agentStateVersion}`);
    const version = Number(match[1]);
    this.live(version);
    return version;
  }
}
