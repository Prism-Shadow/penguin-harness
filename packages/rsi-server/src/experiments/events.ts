export interface RunEventRecord {
  seq: number;
  event: string;
  ts: string;
  data: Record<string, unknown>;
}

interface Subscriber {
  afterSeq: number;
  send: (ev: RunEventRecord) => void;
  close: () => void;
}

export interface RunEventBusOptions {
  maxTerminalRuns?: number;
}

const DEFAULT_MAX_TERMINAL_RUNS = 256;

export class RunEventBus {
  private readonly subscribers = new Map<string, Set<Subscriber>>();
  private readonly history = new Map<string, RunEventRecord[]>();
  private readonly terminal = new Set<string>();
  private readonly terminalOrder: string[] = [];
  private readonly maxTerminalRuns: number;

  constructor(options: RunEventBusOptions = {}) {
    this.maxTerminalRuns = options.maxTerminalRuns ?? DEFAULT_MAX_TERMINAL_RUNS;
  }

  emit(runId: string, event: string, data: Record<string, unknown>, ts: string): RunEventRecord {
    const list = this.history.get(runId) ?? [];
    const record: RunEventRecord = { seq: list.length + 1, event, ts, data };
    list.push(record);
    this.history.set(runId, list);

    const subs = this.subscribers.get(runId);
    if (subs !== undefined) {
      for (const sub of [...subs]) {
        if (record.seq > sub.afterSeq) sub.send(record);
      }
    }
    return record;
  }

  complete(runId: string): void {
    if (!this.terminal.has(runId)) {
      this.terminal.add(runId);
      this.terminalOrder.push(runId);
      while (this.terminalOrder.length > this.maxTerminalRuns) {
        this.evict(this.terminalOrder.shift()!);
      }
    }
    const subs = this.subscribers.get(runId);
    if (subs !== undefined) {
      for (const sub of [...subs]) sub.close();
      this.subscribers.delete(runId);
    }
  }

  private evict(runId: string): void {
    this.terminal.delete(runId);
    this.history.delete(runId);
    const subs = this.subscribers.get(runId);
    if (subs !== undefined) {
      for (const sub of [...subs]) sub.close();
      this.subscribers.delete(runId);
    }
  }

  subscribe(args: {
    runId: string;
    initialEvents?: readonly RunEventRecord[];
    alreadyTerminal?: boolean;
    afterSeq?: number;
    onEvent: (ev: RunEventRecord) => void;
    onClose: () => void;
  }): () => void {
    const afterSeq = args.afterSeq ?? 0;
    const terminal = args.alreadyTerminal === true || this.terminal.has(args.runId);
    const known = this.history.get(args.runId) ?? args.initialEvents ?? [];
    // A terminal replay is served from the caller's copy; retaining it would bypass the cap.
    if (!terminal && !this.history.has(args.runId) && known.length > 0) {
      this.history.set(args.runId, [...known]);
    }

    for (const ev of known) {
      if (ev.seq > afterSeq) args.onEvent(ev);
    }

    if (terminal) {
      args.onClose();
      return () => undefined;
    }

    const sub: Subscriber = {
      afterSeq: Math.max(afterSeq, known.at(-1)?.seq ?? 0),
      send: args.onEvent,
      close: args.onClose,
    };
    let set = this.subscribers.get(args.runId);
    if (set === undefined) {
      set = new Set();
      this.subscribers.set(args.runId, set);
    }
    set.add(sub);

    return () => {
      set.delete(sub);
      if (set.size === 0) this.subscribers.delete(args.runId);
    };
  }

  closeAll(): void {
    for (const subs of this.subscribers.values()) {
      for (const sub of [...subs]) sub.close();
    }
    this.subscribers.clear();
  }
}

export function formatSseEvent(ev: RunEventRecord): string {
  return `id: ${ev.seq}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`;
}
