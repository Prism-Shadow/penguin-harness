import { describe, expect, it, vi } from "vitest";
import { ConsoleLog } from "../src/log.js";

describe("ConsoleLog", () => {
  it("writes a line to console.log", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      new ConsoleLog().line("hello");
      expect(spy).toHaveBeenCalledWith("hello");
    } finally {
      spy.mockRestore();
    }
  });
});
