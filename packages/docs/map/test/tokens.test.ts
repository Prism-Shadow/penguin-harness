import { expect, it } from "vitest";
import { countTokens } from "../src/tokens";

/** Given a text that writes a model's control token, when it is counted, then it is text like the rest. */
it("counts a document that quotes a control token", () => {
  expect(countTokens("Ends with <|endoftext|>.")).toBeGreaterThan(countTokens("Ends with ."));
});
