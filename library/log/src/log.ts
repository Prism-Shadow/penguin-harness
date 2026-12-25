import { Component, Interface } from "@prismshadow/penguin-core/kernel";

/** The process log; a test replaces it with a sink. */
@Interface()
export abstract class Log {
  abstract line(text: string): void;
}

/** The process log; a test replaces it with a sink. */
@Component()
export class ConsoleLog implements Log {
  line(text: string): void {
    console.log(text);
  }
}
