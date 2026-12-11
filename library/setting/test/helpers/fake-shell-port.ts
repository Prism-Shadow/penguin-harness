/**
 * The desktop shell's message port as the relay sees it (`process.parentPort`, the
 * `ShellPort` of this package's desktop-update-port.ts): frames the server posts are
 * recorded, frames the shell sends are emitted. The server suite's own fake
 * (packages/server/test/helpers/fake-shell-port.ts), copied so this package's tests need no
 * import from the server.
 */
import type { ShellPort } from "../../src/desktop-update-port.js";

type Listener = (e: { data: unknown }) => void;

export class FakePort implements ShellPort {
  readonly sent: unknown[] = [];
  onPost: ((message: unknown) => void) | null = null;
  private readonly listeners = new Set<Listener>();

  on(_event: "message", listener: Listener): void {
    this.listeners.add(listener);
  }

  off(_event: "message", listener: Listener): void {
    this.listeners.delete(listener);
  }

  postMessage(message: unknown): void {
    this.sent.push(message);
    this.onPost?.(message);
  }

  /** A frame from the shell. */
  emit(data: unknown): void {
    for (const listener of [...this.listeners]) listener({ data });
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}
