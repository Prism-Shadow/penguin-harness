/**
 * A fixed number of tasks at a time, the rest waiting in order. Composer images are decoded and
 * uploaded through one of these each, so sixty pasted photos cost two decoded bitmaps and two
 * uploads at any moment — not sixty of each racing for memory and the browser's six connections.
 */
export class Limiter {
  #active = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(private readonly max: number) {}

  /** Runs `task` once a slot is free; the slot is released however it settles. */
  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#active >= this.max) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    this.#active++;
    try {
      return await task();
    } finally {
      this.#active--;
      this.#waiting.shift()?.();
    }
  }
}
