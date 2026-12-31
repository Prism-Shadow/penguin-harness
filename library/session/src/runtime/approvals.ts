/**
 * Tool call approval: ApproveFn factory + pending
 * approval registry.
 *
 * Approval mode semantics match the CLI (packages/cli/src/approval.ts):
 *   allow-all auto-approves; deny-all auto-denies; read-only allows read-only tools
 *   (permission==="r") and routes the rest to manual approval; always-ask routes
 *   everything to manual approval. Routing to manual approval registers a pending entry
 *   and pushes an `approval_request` via SSE, suspending until the frontend decides via
 *   `POST /approvals/:toolCallId`; no timeout — a question waits for its person, whatever
 *   the mode becomes meanwhile, and is closed when the run that asked is stopped.
 *
 * An unattended Session takes that one route differently: there is no frontend to ask, so
 * the call is denied on the spot instead of suspending forever (see `unattended` below).
 *
 * A call a command-policy `ask` rule matched never reaches the mode: core hands it to the
 * same callback with a policy reason (`context.reason`), and the callback takes the manual
 * route under every mode but deny-all (still a denial) — with the reason on the pending
 * entry, so the card can say why it asks.
 *
 * The request also says when the call's path leads outside the Session's workspace
 * (outside-workspace.ts). An allowed call starts at once, so that is looked at again right before:
 * when the path has come to lead somewhere the person was not told of, the call is asked again.
 *
 * Every new call re-reads the current approval_mode (`getMode` reads the DB), so mode changes
 * take effect with the next one.
 * Docs: /docs/tools § "Approval".
 */
import { randomUUID } from "node:crypto";
import type { ApprovalMode, Approvals, PendingApproval } from "../session.js";
import { outsideWorkspace } from "./outside-workspace.js";
import type {
  ApprovalContext,
  ApprovalDecision,
  ApproveFn,
  AmspRecord,
  ToolCallPayload,
} from "@prismshadow/penguin-core";

// The Approvals contract and PendingApproval moved to @prismshadow/penguin-library-session
// (the AgentState closed shape reaches them); re-exported here for the existing import paths.
export type { Approvals, PendingApproval };

/** An open question and its one answer, whoever waits for it. */
interface OpenQuestion {
  question: PendingApproval;
  answer: Promise<ApprovalDecision>;
  settle: (decision: ApprovalDecision) => void;
  /** Ends it without a person's answer: whoever waits gets `deny`. */
  close: () => void;
}

/** What a question asks, whole: the same call put again is the same question. */
const callOf = ({ origin = [], payload }: AmspRecord<ToolCallPayload>): string =>
  JSON.stringify([origin, payload]);

/** The open questions of one loaded Session, its subagents' among them. */
export class ApprovalRegistry implements Approvals {
  private readonly open = new Map<string, OpenQuestion>();
  /** How many questions there were under each `tool_call_id`. */
  private readonly asked = new Map<string, number>();

  constructor(
    private readonly publish?: (
      type: "approval_request" | "approval_closed",
      question: PendingApproval,
    ) => void,
    /** Hears every change of `size`. */
    private readonly onChange?: () => void,
  ) {}

  get size(): number {
    return this.open.size;
  }

  /** All open questions (for subscription replay). */
  list(): PendingApproval[] {
    return [...this.open.values()].map(({ question }) => question);
  }

  timesAsked(toolCallId: string): number {
    return this.asked.get(toolCallId) ?? 0;
  }

  /**
   * Asks a person, or waits with whoever asked about this call already: a subagent's question is
   * put again when the parent's call that held it returns. When `signal` aborts, nobody needs the
   * answer any more and the question is closed.
   */
  ask(
    toolCall: AmspRecord<ToolCallPayload>,
    why: Pick<PendingApproval, "reason" | "outside"> = {},
    signal?: AbortSignal,
  ): Pick<OpenQuestion, "question" | "answer"> {
    const call = callOf(toolCall);
    const before = this.open.get(call);
    if (before !== undefined) return before;
    const { origin, payload } = toolCall;
    const question: PendingApproval = {
      id: randomUUID(),
      toolCall,
      ...(origin !== undefined ? { origin } : {}),
      ...(why.reason !== undefined ? { reason: why.reason } : {}),
      ...(why.outside !== undefined ? { outside: why.outside } : {}),
    };
    let resolve!: (decision: ApprovalDecision) => void;
    const answer = new Promise<ApprovalDecision>((settled) => (resolve = settled));
    const settle = (decision: ApprovalDecision): void => {
      this.open.delete(call);
      signal?.removeEventListener("abort", close);
      this.onChange?.();
      resolve(decision);
    };
    const close = (): void => {
      settle("deny");
      this.publish?.("approval_closed", question);
    };
    signal?.addEventListener("abort", close);
    this.asked.set(payload.tool_call_id, this.timesAsked(payload.tool_call_id) + 1);
    this.open.set(call, { question, answer, settle, close });
    this.onChange?.();
    this.publish?.("approval_request", question);
    return { question, answer };
  }

  /** Submits the answer to the question `id`; false when it is not open (any more). */
  decide(id: string, decision: ApprovalDecision): boolean {
    const asked = [...this.open.values()].find(({ question }) => question.id === id);
    asked?.settle(decision);
    return asked !== undefined;
  }

  /** The Session goes: every question ends without an answer. */
  closeAll(): void {
    for (const { close } of [...this.open.values()]) close();
  }
}

/**
 * Build the approve callback: re-reads the approval mode on every call; when routed to
 * manual approval, asks a person through the registry — unless the Session is unattended,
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
  /** The Session's workspace, which its subagents share; without one, no path is looked at. */
  workspace?: () => string | undefined;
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
}): ApproveFn {
  const { getMode, toolPermission, registry, workspace, unattended } = args;
  /** The calls a person is being asked about, from the first look until the decision. */
  const underWay = new Map<string, Promise<ApprovalDecision>>();
  const askPerson = async (
    toolCall: AmspRecord<ToolCallPayload>,
    context?: ApprovalContext,
    signal?: AbortSignal,
  ): Promise<ApprovalDecision> => {
    if (unattended?.() === true) return "deny";
    const look = async () => {
      const root = workspace?.();
      const { name, arguments: argsJson } = toolCall.payload;
      return root === undefined ? undefined : outsideWorkspace(name, argsJson, root);
    };
    let outside = await look();
    for (;;) {
      if (signal?.aborted) return "deny";
      const { question, answer } = registry.ask(
        toolCall,
        { ...context, ...(outside !== undefined ? { outside } : {}) },
        signal,
      );
      const decision = await answer;
      if (decision !== "allow") return decision;
      const told = question.outside;
      const now = await look();
      const isTold =
        now === undefined ||
        (now.path === told?.path && (told.unchecked === true || now.unchecked !== true));
      if (isTold) return "allow";
      outside = { ...now, moved: true };
    }
  };
  /** Puts the call to a person, or waits with whoever put this very call and has no answer yet. */
  const manual = async (
    toolCall: AmspRecord<ToolCallPayload>,
    context?: ApprovalContext,
    signal?: AbortSignal,
  ): Promise<ApprovalDecision> => {
    const call = callOf(toolCall);
    let asking = underWay.get(call);
    if (asking === undefined) {
      asking = askPerson(toolCall, context, signal).finally(() => underWay.delete(call));
      underWay.set(call, asking);
    }
    const decision = await asking;
    return signal?.aborted ? "deny" : decision;
  };
  return async (toolCall, context, signal) => {
    // Being asked already: the answer is the person's, whatever the mode is by now.
    if (underWay.has(callOf(toolCall))) return manual(toolCall, context, signal);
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
