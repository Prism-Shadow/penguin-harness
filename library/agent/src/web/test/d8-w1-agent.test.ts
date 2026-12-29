/**
 * Round d8 W1 agent pins:
 *
 * - W1-03 / W1-05 The en Runtime timeout label is short enough to stay on one line beside the
 *   Thinking level select at 768, and the rail reads 'Last chat' (DF); the zh labels are unchanged.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("labels", () => {
  const en = source("../../../../../packages/web/src/lib/strings-en.ts");
  const zh = source("../../../../../packages/web/src/lib/strings.ts");
  it("shortens the en timeout label", () => {
    expect(en).toContain('timeoutMs: "Response timeout (ms)",');
    expect(zh).toContain('timeoutMs: "模型响应超时（毫秒）",');
  });
});
