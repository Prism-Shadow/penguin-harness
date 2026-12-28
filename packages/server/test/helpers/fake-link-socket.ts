/**
 * The desktop shell's end of the desktop link as the server sees it: a `ws` WebSocket handed to
 * the process's DesktopLink (library/setting desktop-link.ts `LinkSocket`). Frames the server
 * sends are recorded (parsed), frames the shell sends are emitted as JSON text, and the shell
 * can leave. One fake for every suite that plays a linked desktop shell.
 */
import type { LinkSocket } from "@prismshadow/penguin-library-setting/desktop-link";

type MessageListener = (data: unknown) => void;

export class FakeLinkSocket implements LinkSocket {
  readyState = 1;
  readonly sent: unknown[] = [];
  /** The close code the server closed this socket with, once it did. */
  closedWith: number | null = null;
  onSend: ((frame: unknown) => void) | null = null;
  private readonly messages = new Set<MessageListener>();
  private readonly closes = new Set<() => void>();

  send(data: string): void {
    const frame = JSON.parse(data) as unknown;
    this.sent.push(frame);
    this.onSend?.(frame);
  }

  close(code?: number): void {
    if (this.readyState === 3) return;
    this.closedWith = code ?? 1000;
    this.leave();
  }

  on(event: "message" | "close" | "error", listener: (...args: never[]) => void): unknown {
    if (event === "message") this.messages.add(listener as MessageListener);
    if (event === "close") this.closes.add(listener as () => void);
    return this;
  }

  /** A frame from the shell, as the text a WebSocket message carries. */
  emit(frame: unknown): void {
    const text = Buffer.from(JSON.stringify(frame));
    for (const listener of [...this.messages]) listener(text);
  }

  /** The shell goes away (its socket closes). */
  leave(): void {
    this.readyState = 3;
    for (const listener of [...this.closes]) listener();
  }
}
