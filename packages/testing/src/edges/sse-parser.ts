/**
 * Incremental `text/event-stream` parser for tests consuming HTTP SSE responses.
 */
export interface SseEvent {
  readonly id: string | null;
  readonly event: string;
  readonly data: string;
}

/**
 * Feed chunks in any split and collect completed events. `flush()` dispatches a trailing
 * partial event whose terminating blank line never arrived.
 */
export class SseParser {
  #pending = "";
  #id: string | null = null;
  #event: string | null = null;
  #data: string[] = [];

  feed(chunk: string): SseEvent[] {
    const out: SseEvent[] = [];
    this.#pending += chunk;
    for (;;) {
      const nl = this.#pending.indexOf("\n");
      if (nl === -1) break;
      let line = this.#pending.slice(0, nl);
      this.#pending = this.#pending.slice(nl + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      const event = this.#line(line);
      if (event !== null) out.push(event);
    }
    return out;
  }

  flush(): SseEvent | null {
    if (this.#pending !== "") {
      const line = this.#pending;
      this.#pending = "";
      const event = this.#line(line);
      if (event !== null) return event;
    }
    return this.#dispatch();
  }

  #line(line: string): SseEvent | null {
    if (line === "") return this.#dispatch();
    if (line.startsWith(":")) return null;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    switch (field) {
      case "id":
        this.#id = value;
        break;
      case "event":
        this.#event = value;
        break;
      case "data":
        this.#data.push(value);
        break;
      default:
        break;
    }
    return null;
  }

  #dispatch(): SseEvent | null {
    if (this.#data.length === 0 && this.#event === null && this.#id === null) return null;
    const event: SseEvent = {
      id: this.#id,
      event: this.#event ?? "message",
      data: this.#data.join("\n"),
    };
    this.#id = null;
    this.#event = null;
    this.#data = [];
    return event;
  }
}
