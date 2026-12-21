/**
 * The candidate tree: every agent-state variant a loop tries, as monotonic versions that
 * are never reused (PRFC-0019's learning-slot rule), with parent links for lineage, a
 * current pointer for rollback, and the latest evaluation attached to each version.
 */
import type { Candidate, EvaluationRecord } from "./types.js";

export interface CandidateTreeJson {
  next_version: number;
  current_version: number;
  candidates: Candidate[];
  evaluations: Record<string, EvaluationRecord>;
}

export class CandidateTree {
  private readonly candidates = new Map<number, Candidate>();
  private readonly evaluations = new Map<string, EvaluationRecord>();
  private nextVersion: number;
  private currentVersion: number;

  constructor(rootFiles: Record<string, string>, note = "root") {
    this.nextVersion = 2;
    this.currentVersion = 1;
    this.candidates.set(1, {
      version: 1,
      parent_version: null,
      agent_state_version: "v1",
      files: { ...rootFiles },
      status: "committed",
      note,
      reject_reason: null,
    });
  }

  /** Adds a child of `parentVersion` as the next version and returns it. */
  commit(parentVersion: number, files: Record<string, string>, note = ""): Candidate {
    this.get(parentVersion);
    const version = this.nextVersion++;
    const candidate: Candidate = {
      version,
      parent_version: parentVersion,
      agent_state_version: `v${version}`,
      files: { ...files },
      status: "committed",
      note,
      reject_reason: null,
    };
    this.candidates.set(version, candidate);
    return candidate;
  }

  /** Marks a version rejected; it stays in the tree and its version is never handed out again. */
  reject(version: number, reason: string): void {
    const candidate = this.get(version);
    candidate.status = "rejected";
    candidate.reject_reason = reason;
    if (this.currentVersion === version) {
      const parent = candidate.parent_version;
      if (parent === null) throw new Error("cannot reject the root while it is current");
      this.currentVersion = parent;
    }
  }

  /** The gate's promotion path: points `current` at the approved challenger. */
  promote(version: number): void {
    const candidate = this.get(version);
    if (candidate.status === "rejected") throw new Error(`v${version} is rejected`);
    this.currentVersion = version;
  }

  /**
   * Retreats `current` to the root or a version with a complete evaluation. A candidate
   * that never passed evaluation cannot become current this way: only the gate promotes.
   */
  rollbackTo(version: number): void {
    const candidate = this.get(version);
    if (candidate.status === "rejected") throw new Error(`v${version} is rejected`);
    if (version !== 1 && !this.evaluations.get(candidate.agent_state_version)?.metrics) {
      throw new Error(`v${version} has no complete evaluation`);
    }
    this.currentVersion = version;
  }

  get(version: number): Candidate {
    const candidate = this.candidates.get(version);
    if (!candidate) throw new Error(`unknown version v${version}`);
    return candidate;
  }

  has(version: number): boolean {
    return this.candidates.has(version);
  }

  current(): Candidate {
    return this.get(this.currentVersion);
  }

  /** The chain from the root to `version`, inclusive, in birth order. */
  lineage(version: number): Candidate[] {
    const chain: Candidate[] = [];
    let node: Candidate | undefined = this.get(version);
    while (node) {
      chain.push(node);
      node = node.parent_version === null ? undefined : this.get(node.parent_version);
    }
    return chain.reverse();
  }

  attachEvaluation(record: EvaluationRecord): void {
    this.versionOf(record.agent_state_version);
    if (!Number.isInteger(record.runs_per_case)) {
      throw new Error("runs_per_case must be an integer");
    }
    this.evaluations.set(record.agent_state_version, record);
  }

  evaluationOf(version: number): EvaluationRecord | null {
    return this.evaluations.get(`v${version}`) ?? null;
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
      const metrics = this.evaluations.get(candidate.agent_state_version)?.metrics;
      if (!metrics) continue;
      if (metrics.score > bestScore) {
        best = candidate;
        bestScore = metrics.score;
      }
    }
    return best;
  }

  toJSON(): CandidateTreeJson {
    return {
      next_version: this.nextVersion,
      current_version: this.currentVersion,
      candidates: [...this.candidates.values()],
      evaluations: Object.fromEntries(this.evaluations),
    };
  }

  static fromJSON(json: CandidateTreeJson): CandidateTree {
    const tree = new CandidateTree({});
    tree.candidates.clear();
    let maxVersion = 0;
    for (const candidate of json.candidates) {
      if (!Number.isInteger(candidate.version) || candidate.version < 1) {
        throw new Error(`not a candidate version: ${candidate.version}`);
      }
      if (candidate.agent_state_version !== `v${candidate.version}`) {
        throw new Error(`v${candidate.version} names ${candidate.agent_state_version}`);
      }
      tree.candidates.set(candidate.version, { ...candidate, files: { ...candidate.files } });
      maxVersion = Math.max(maxVersion, candidate.version);
    }
    if (!tree.candidates.has(1)) throw new Error("a tree must carry its root v1");
    for (const candidate of tree.candidates.values()) {
      if (candidate.version === 1) {
        if (candidate.parent_version !== null) throw new Error("the root has no parent");
      } else if (
        candidate.parent_version === null ||
        !tree.candidates.has(candidate.parent_version)
      ) {
        throw new Error(`v${candidate.version} has no parent in the tree`);
      }
    }
    // A persisted next_version below the highest born version would reuse a version.
    tree.nextVersion = Math.max(json.next_version, maxVersion + 1);
    tree.currentVersion = json.current_version;
    if (tree.get(tree.currentVersion).status === "rejected") {
      throw new Error("the current version is rejected");
    }
    for (const [key, record] of Object.entries(json.evaluations)) {
      tree.versionOf(key);
      if (!Number.isInteger(record.runs_per_case)) {
        throw new Error("runs_per_case must be an integer");
      }
      tree.evaluations.set(key, record);
    }
    return tree;
  }

  private versionOf(agentStateVersion: string): number {
    const match = /^v(\d+)$/.exec(agentStateVersion);
    if (!match) throw new Error(`not an agent_state_version: ${agentStateVersion}`);
    const version = Number(match[1]);
    this.get(version);
    return version;
  }
}
