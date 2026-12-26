import { Component, Interface } from "@prismshadow/penguin-core/kernel";

/** A clock every node reads time through; a test replaces it with a frozen one. */
@Interface()
export abstract class Clock {
  abstract now(): Date;
}

/** Wall-clock time; a test replaces it with a frozen one. */
@Component()
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** Shared stateless wall-clock instance for non-DI callers that default their `Clock`. */
export const systemClock: Clock = new SystemClock();
