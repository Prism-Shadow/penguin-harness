import type { CodemodeApprovalRef } from "@prismshadow/amsp";

interface Subscribers {
  count: number;
  controller: AbortController;
}

// An existing stream and approval record can outlive its implementation module during HMR.
const key = Symbol.for("penguin.codemode.approvalClients.v1");
const global = globalThis as typeof globalThis & {
  [key]?: {
    streams: WeakMap<object, Subscribers>;
    approvals: WeakMap<object, CodemodeApprovalRef>;
  };
};
const state = (global[key] ??= { streams: new WeakMap(), approvals: new WeakMap() });

export function subscribeNestedApprovals(channel: object): () => void {
  const subscribers = state.streams.get(channel) ?? { count: 0, controller: new AbortController() };
  state.streams.set(channel, subscribers);
  subscribers.count += 1;
  return () => {
    subscribers.count -= 1;
    if (subscribers.count !== 0) return;
    state.streams.delete(channel);
    subscribers.controller.abort();
  };
}

export function nestedApprovalSignal(channel: object): AbortSignal | undefined {
  return state.streams.get(channel)?.controller.signal;
}

export function linkCodemodeApproval(call: object, parent: CodemodeApprovalRef): void {
  state.approvals.set(call, parent);
}

export function codemodeApprovalOf(call: object): CodemodeApprovalRef | undefined {
  return state.approvals.get(call);
}
