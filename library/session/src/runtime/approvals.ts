/**
 * Tool call approval: ApproveFn factory + pending
 * approval registry.
 *
 * Approval mode semantics match the CLI (packages/cli/src/approval.ts):
 *   allow-all auto-approves; deny-all auto-denies; read-only allows read-only tools
 *   (permission==="r") and routes the rest to manual approval; always-ask routes
 *   everything to manual approval. Routing to manual approval registers a pending entry
 *   and pushes an `approval_request` via SSE, suspending until the frontend decides via
 *   `POST /approvals/:toolCallId`; no timeout — pending approvals are resolved to deny
 *   when the Task is interrupted (then proceeds through the abort flow). A question put a
 *   second time, as a subagent's is when it moves to the background, stays the one it was. A
 *   question whose run was stopped is withdrawn, and `approval_closed` tells every page.
 *
 * An unattended Session takes that one route differently: there is no frontend to ask, so
 * the call is denied on the spot instead of suspending forever (see `unattended` below).
 *
 * A call a command-policy `ask` rule matched never reaches the mode: core hands it to the
 * same callback with a policy reason (`context.reason`), and the callback takes the manual
 * route under every mode but deny-all (still a denial) — with the reason on the pending
 * entry, so the card can say why it asks.
 *
 * The request also names the paths that lead outside the Session's workspace
 * (outside-workspace.ts): a path alone does not show where its links end. An allowed call starts
 * at once, so they are looked at again right before: when one of them leads somewhere outside that
 * the person was not told of (a link made while the question stood), or can no longer be checked,
 * the call is asked again. No question is open during a look, so a run that is stopped meanwhile is
 * known by its signal alone: nothing is asked or allowed for it any more.
 *
 * Every new call re-reads the current approval_mode (`getMode` reads the DB), so a mode change
 * takes effect with the next one. A question that is open waits for its person whatever the mode
 * has become since.
 * Docs: /docs/tools § "Approval".
 */
import { randomUUID } from "node:crypto";
import type { ApprovalMode, ApprovalReason, Approvals, PendingApproval } from "../session.js";
import { outsideWorkspace } from "./outside-workspace.js";
import type {
  ApprovalContext,
  ApprovalDecision,
  ApproveFn,
  AmspRecord,
  ToolCallPayload,
} from "@prismshadow/penguin-core";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";

// The Approvals contract and PendingApproval moved to @prismshadow/penguin-library-session
// (the AgentState closed shape reaches them); re-exported here for the existing import paths.
export type { Approvals, PendingApproval };

interface PendingEntry extends PendingApproval {
  /** The one answer, whoever waits for it: a question put again waits for the same one. */
  answer: Promise<ApprovalDecision>;
  /** The person's decision. */
  resolve: (decision: ApprovalDecision) => void;
  /** Ends the question without one: whoever waits gets `deny`, and `onClosed` hears of it. */
  close: () => void;
}

/**
 * A call's key: the subagent that makes it (its origin chain, none for the Session's own call)
 * and its `tool_call_id`. The id is unique within one Session only — a provider without ids of
 * its own is given the function's name — so two subagents can ask under the same id.
 */
const callKey = (origin: readonly string[] | undefined, toolCallId: string): string =>
  `${origin?.join("/") ?? ""} ${toolCallId}`;

/** Whether two calls are the same one, asked about again: same caller, same id, same request. */
const isSameCall = (a: AmspRecord<ToolCallPayload>, b: AmspRecord<ToolCallPayload>): boolean =>
  callKey(a.origin, a.payload.tool_call_id) === callKey(b.origin, b.payload.tool_call_id) &&
  a.payload.name === b.payload.name &&
  a.payload.arguments === b.payload.arguments;

const asPending = (entry: PendingApproval): PendingApproval => {
  const { id, toolCall, origin, reason, outside } = entry;
  return {
    id,
    toolCall,
    ...(origin !== undefined ? { origin } : {}),
    ...(reason !== undefined ? { reason } : {}),
    ...(outside !== undefined ? { outside } : {}),
  };
};

/** Pending approval registry (see `callKey`), one per loaded Session: a reload keeps it. */
export class ApprovalRegistry implements Approvals {
  private readonly pending = new Map<string, PendingEntry>();
  /** Per `tool_call_id`, whose call each question was about, the ones that ended included. */
  private readonly asked = new Map<string, (readonly string[])[]>();
  /** Inside a multi-entry change (`wait` replacing an entry, `denyAll`, `denyMain`): reported once, at its end. */
  private batching = false;

  /**
   * `onChange` hears every change of `size`, once per call that made it (a `denyAll` over
   * three entries is one change) and never for a call that left the count where it was.
   * `onClosed` hears each question that ended without a person's answer.
   */
  constructor(
    private readonly onChange?: () => void,
    private readonly onClosed?: (question: PendingApproval) => void,
  ) {}

  get size(): number {
    return this.pending.size;
  }

  /**
   * The questions asked so far under this `tool_call_id`, each as the origin of its call. An answer
   * without a question's id is clear only while there is one: with a second, its giver may have
   * seen the other, even one that has ended since.
   */
  askedUnder(toolCallId: string): readonly (readonly string[])[] {
    return this.asked.get(toolCallId) ?? [];
  }

  /** All currently pending approvals (for subscription replay). */
  list(): PendingApproval[] {
    return [...this.pending.values()].map(asPending);
  }

  /**
   * Register and wait for a decision. A call that waits already keeps its entry and gets the
   * same answer: a subagent's question is put again when the parent's call that held it returns
   * (sent to the background, or its waiting time up). Another call under the same key comes from
   * a subagent whose runtime was built anew, so nobody waits for the old entry: it is closed.
   * When `signal` aborts, nobody needs the answer any more and the question is closed.
   */
  wait(
    toolCall: AmspRecord<ToolCallPayload>,
    reason?: ApprovalReason,
    signal?: AbortSignal,
    outside?: OutsidePath[],
  ): Promise<ApprovalDecision> {
    if (signal?.aborted) return Promise.resolve("deny");
    const key = callKey(toolCall.origin, toolCall.payload.tool_call_id);
    const open = this.pending.get(key);
    if (open !== undefined && isSameCall(open.toolCall, toolCall)) return open.answer;
    const { tool_call_id: callId } = toolCall.payload;
    this.asked.set(callId, [...this.askedUnder(callId), toolCall.origin ?? []]);
    return this.batch(() => {
      open?.close();
      let resolve!: (decision: ApprovalDecision) => void;
      const answer = new Promise<ApprovalDecision>((settled) => (resolve = settled));
      const settle = (decision: ApprovalDecision): boolean => {
        if (this.pending.get(key) !== entry) return false;
        this.pending.delete(key);
        this.changed();
        resolve(decision);
        return true;
      };
      const entry: PendingEntry = {
        id: randomUUID(),
        toolCall,
        ...(toolCall.origin !== undefined ? { origin: toolCall.origin } : {}),
        ...(reason !== undefined ? { reason } : {}),
        ...(outside !== undefined ? { outside } : {}),
        answer,
        resolve: settle,
        close: () => {
          if (settle("deny")) this.onClosed?.(asPending(entry));
        },
      };
      this.pending.set(key, entry);
      signal?.addEventListener("abort", entry.close, { once: true });
      return answer;
    });
  }

  /** Submit a decision for the call of `origin` (none: the Session's own); returns false if not found (already decided/unknown). */
  decide(toolCallId: string, decision: ApprovalDecision, origin?: readonly string[]): boolean {
    const entry = this.pending.get(callKey(origin, toolCallId));
    if (!entry) return false;
    entry.resolve(decision);
    return true;
  }

  /** Interruption convergence: resolve all pending approvals as deny. */
  denyAll(): void {
    this.batch(() => {
      for (const entry of [...this.pending.values()]) entry.close();
    });
  }

  /**
   * Task-boundary convergence: deny only the MAIN session's pending approvals (no origin).
   * An origin-tagged approval belongs to a subagent child. One in the background outlives the
   * parent's task and is still blocked on the question, so it stays pending for the user; one
   * that is stopped, with the parent or alone, withdraws its question itself (`wait`'s signal).
   */
  denyMain(): void {
    this.batch(() => {
      for (const entry of [...this.pending.values()]) {
        if (entry.origin === undefined || entry.origin.length === 0) entry.close();
      }
    });
  }

  private changed(): void {
    if (!this.batching) this.onChange?.();
  }

  /** Runs `fn` as one change: `onChange` hears it once, and only when the count moved. */
  private batch<T>(fn: () => T): T {
    if (this.batching) return fn();
    const before = this.pending.size;
    this.batching = true;
    try {
      return fn();
    } finally {
      this.batching = false;
      if (this.pending.size !== before) this.onChange?.();
    }
  }
}

/**
 * Build the approve callback: re-reads the approval mode on every call; when routed to
 * manual approval, registers a pending entry and suspends after pushing an
 * `approval_request` server event via `publishRequest` — unless the Session is unattended,
 * in which case that one route answers deny immediately. A call core hands over with a
 * policy reason (a command-policy `ask` rule matched it) takes the manual route under every
 * mode — allow-all and read-only included — except deny-all, which still denies; the reason
 * rides on the request.
 */
export function makeApprove(args: {
  getMode: () => ApprovalMode;
  /** A tool's permission level, from the running context's toolset (core Session.toolPermission): strict-tier — a permission edit applies when the next context opens. */
  toolPermission: (name: string) => "r" | "rw" | undefined;
  registry: Approvals;
  publishRequest: (pending: PendingApproval) => void;
  /**
   * Whether nobody is watching this Session — an organization's desk, ticket and spawned
   * sessions, the only unattended ones the server drives. Re-read per decision like the
   * mode. It changes exactly one route: a call the mode would hand to a person is denied at
   * once instead of parking for an answer that is never coming, and no `approval_request`
   * is pushed. The automatic answers (allow-all, deny-all, read-only's read tools) and the
   * command policy's veto are untouched — they never asked anyone in the first place. A
   * command-policy `ask` hit takes the manual route too, so an unattended Session denies it
   * at once: nobody is there to give the go-ahead.
   * Absent (development mode) keeps the suspending behaviour.
   */
  unattended?: () => boolean;
  /**
   * The Session's workspace, which its subagents share: the request names the paths that lead
   * out of it. Absent = the request says nothing about where a path leads.
   */
  workspace?: () => string | undefined;
  /** Aborts when the Session's own run is stopped; a subagent's call brings its signal along. */
  runSignal?: () => AbortSignal | undefined;
}): ApproveFn {
  const { getMode, toolPermission, registry, publishRequest, unattended, workspace, runSignal } =
    args;
  const openQuestion = (toolCall: AmspRecord<ToolCallPayload>): PendingApproval | undefined =>
    registry.list().find((pending) => isSameCall(pending.toolCall, toolCall));
  /**
   * Asks, or waits with whoever asked about this call already: a question is published once.
   * `told` is what the open question says, whoever put it.
   */
  const ask = (
    toolCall: AmspRecord<ToolCallPayload>,
    { reason }: ApprovalContext,
    signal: AbortSignal | undefined,
    paths: OutsidePath[],
  ): { answer: Promise<ApprovalDecision>; told: OutsidePath[] } => {
    const isOpen = openQuestion(toolCall) !== undefined;
    const answer = registry.wait(toolCall, reason, signal, paths.length > 0 ? paths : undefined);
    const question = openQuestion(toolCall);
    if (question !== undefined && !isOpen) publishRequest(question);
    return { answer, told: question?.outside ?? [] };
  };
  const manual = async (
    toolCall: AmspRecord<ToolCallPayload>,
    context: ApprovalContext = {},
    signal?: AbortSignal,
  ): Promise<ApprovalDecision> => {
    if (unattended?.() === true) return "deny";
    const stopped = signal ?? (toolCall.origin?.length ? undefined : runSignal?.());
    const look = async (): Promise<OutsidePath[]> => {
      const root = workspace?.();
      const { name, arguments: argsJson } = toolCall.payload;
      return root === undefined ? [] : outsideWorkspace(name, argsJson, root);
    };
    // A question that is open already has told the person what it looked at.
    let paths = openQuestion(toolCall) === undefined ? await look() : [];
    for (;;) {
      if (stopped?.aborted) return "deny";
      const { answer, told } = ask(toolCall, context, signal, paths);
      const decision = await answer;
      if (decision !== "allow") return decision;
      const isKnown = (now: OutsidePath): boolean =>
        told.some(
          (then) =>
            then.argument === now.argument &&
            then.path === now.path &&
            // Told that it leads there, the person has not been told that nobody knows any more.
            (then.unchecked === true || now.unchecked !== true),
        );
      const now = await look();
      if (stopped?.aborted) return "deny";
      if (now.every(isKnown)) return decision;
      paths = now.map((place) => (isKnown(place) ? place : { ...place, moved: true }));
    }
  };
  return async (toolCall, context, signal) => {
    // Asked already, and still open: the pages, the terminal and the messaging bridge show it. Its
    // answer is the person's, and is asked for once.
    if (openQuestion(toolCall) !== undefined) return manual(toolCall, context, signal);
    const mode = getMode();
    // The Project's security policy wants a person: the mode's automatic yes does not apply.
    if (context?.reason !== undefined) {
      return mode === "deny-all" ? "deny" : manual(toolCall, context, signal);
    }
    switch (mode) {
      case "allow-all":
        return "allow";
      case "deny-all":
        return "deny";
      case "read-only":
        // Auto-approve read-only tools; route read-write/unknown tools to manual approval (matches CLI semantics).
        if (toolPermission(toolCall.payload.name) === "r") return "allow";
        return manual(toolCall, context, signal);
      case "always-ask":
      default:
        return manual(toolCall, context, signal);
    }
  };
}
