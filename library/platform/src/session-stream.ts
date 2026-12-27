/**
 * Internal per-Session live-stream state owned directly by {@link SessionManager}:
 *   - monotonic `<epoch>-<seq>` event numbering (for `/messages` live-tail cursor alignment
 *     and `Last-Event-ID` resume);
 *   - bounded in-memory replay ring (10,000 events / 8MB) so brief disconnects during a
 *     streaming reply and AMSP `Last-Event-ID` resumes recover without rebuilding history;
 *   - co-owned {@link StreamImages} table, released automatically on idle sweep or session delete.
 *
 * Not a DI module or cross-domain bus: external readers reach a Session's stream through
 * `Sessions` (`SessionManager`) and HTTP routes render it directly with `eventStream`.
 */
import { randomUUID } from "node:crypto";
import type { SessionStreamEvent } from "@prismshadow/penguin-library-session";
import { StreamImages } from "@prismshadow/penguin-library-session/runtime/stream-images";

export type SessionStreamListener = (evt: SessionStreamEvent) => void;

export interface SessionStreamReplay {
  hit: boolean;
  events: SessionStreamEvent[];
}

export interface SessionStreamsOptions {
  maxBufferCount?: number;
  maxBufferBytes?: number;
  idleMs?: number;
}

const DEFAULT_MAX_COUNT = 10_000;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_IDLE_MS = 30 * 60 * 1000;

interface BufferedEvent {
  seq: number;
  evt: SessionStreamEvent;
}

class PerSessionStream {
  readonly epoch: string = randomUUID().slice(0, 8);
  private nextSeq = 1;
  private buffer: BufferedEvent[] = [];
  private bufferBytes = 0;
  private lastEvictedSeq = 0;
  private readonly listeners = new Set<SessionStreamListener>();
  private readonly maxCount: number;
  private readonly maxBytes: number;
  lastActivityMs = Date.now();
  images?: StreamImages;

  constructor(opts: Pick<SessionStreamsOptions, "maxBufferCount" | "maxBufferBytes"> = {}) {
    this.maxCount = opts.maxBufferCount ?? DEFAULT_MAX_COUNT;
    this.maxBytes = opts.maxBufferBytes ?? DEFAULT_MAX_BYTES;
  }

  get cursor(): string {
    return `${this.epoch}-${this.nextSeq - 1}`;
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }

  publish(data: unknown, event?: string): SessionStreamEvent {
    this.lastActivityMs = Date.now();
    const serialized = typeof data === "string" ? data : JSON.stringify(data);
    const seq = this.nextSeq++;
    const evt: SessionStreamEvent = { id: `${this.epoch}-${seq}`, data: serialized };
    if (event !== undefined) evt.event = event;

    this.buffer.push({ seq, evt });
    this.bufferBytes += serialized.length;
    while (
      this.buffer.length > 0 &&
      (this.buffer.length > this.maxCount || this.bufferBytes > this.maxBytes)
    ) {
      const evicted = this.buffer.shift()!;
      this.bufferBytes -= evicted.evt.data.length;
      this.lastEvictedSeq = Math.max(this.lastEvictedSeq, evicted.seq);
    }

    for (const listener of [...this.listeners]) {
      try {
        listener(evt);
      } catch {
        // Isolate subscriber failures.
      }
    }
    return evt;
  }

  subscribe(listener: SessionStreamListener): () => void {
    this.listeners.add(listener);
    this.lastActivityMs = Date.now();
    return () => {
      this.listeners.delete(listener);
      this.lastActivityMs = Date.now();
    };
  }

  replayAfter(lastEventId: string): SessionStreamReplay {
    const sep = lastEventId.lastIndexOf("-");
    if (sep <= 0) return { hit: false, events: [] };
    const epoch = lastEventId.slice(0, sep);
    const seq = Number.parseInt(lastEventId.slice(sep + 1), 10);
    if (epoch !== this.epoch || !Number.isInteger(seq) || seq < 0) {
      return { hit: false, events: [] };
    }
    const hit = seq >= this.lastEvictedSeq && seq < this.nextSeq;
    if (!hit) return { hit: false, events: [] };
    return { hit: true, events: this.buffer.filter((e) => e.seq > seq).map((e) => e.evt) };
  }
}

export class SessionStreams {
  private readonly streams = new Map<string, PerSessionStream>();
  private readonly idleMs: number;
  private readonly opts: SessionStreamsOptions;

  constructor(opts: SessionStreamsOptions = {}) {
    this.opts = opts;
    this.idleMs = opts.idleMs ?? DEFAULT_IDLE_MS;
  }

  private ensure(sessionId: string): PerSessionStream {
    let stream = this.streams.get(sessionId);
    if (stream === undefined) {
      stream = new PerSessionStream(this.opts);
      this.streams.set(sessionId, stream);
    }
    return stream;
  }

  publish(sessionId: string, data: unknown, event?: string): SessionStreamEvent {
    return this.ensure(sessionId).publish(data, event);
  }

  publishIfActive(
    sessionId: string,
    data: unknown,
    event?: string,
  ): SessionStreamEvent | undefined {
    return this.streams.get(sessionId)?.publish(data, event);
  }

  subscribe(sessionId: string, listener: SessionStreamListener): () => void {
    return this.ensure(sessionId).subscribe(listener);
  }

  cursor(sessionId: string): string {
    return this.ensure(sessionId).cursor;
  }

  replayAfter(sessionId: string, lastEventId: string): SessionStreamReplay {
    const stream = this.streams.get(sessionId);
    if (stream === undefined) return { hit: false, events: [] };
    return stream.replayAfter(lastEventId);
  }

  streamImagesOf(sessionId: string): StreamImages {
    const stream = this.ensure(sessionId);
    return (stream.images ??= new StreamImages());
  }

  heldStreamImages(sessionId: string): StreamImages | undefined {
    return this.streams.get(sessionId)?.images;
  }

  has(sessionId: string): boolean {
    return this.streams.has(sessionId);
  }

  subscriberCount(sessionId: string): number {
    return this.streams.get(sessionId)?.subscriberCount ?? 0;
  }

  evict(sessionId: string): void {
    this.streams.delete(sessionId);
  }

  sweep(isActive: (sessionId: string) => boolean, now: number = Date.now()): void {
    for (const [sessionId, stream] of this.streams) {
      if (isActive(sessionId)) continue;
      if (stream.subscriberCount === 0 && now - stream.lastActivityMs > this.idleMs) {
        this.streams.delete(sessionId);
      }
    }
  }

  clear(): void {
    this.streams.clear();
  }
}
