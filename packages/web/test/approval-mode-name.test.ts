/**
 * The approval mode that lets reads through has one name, the one of the menu it is chosen in: every
 * text that points at the mode uses it, so it is found there.
 */
import { expect, it } from "vitest";
import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

it.each([
  ["Chinese", zh, "「放行只读」"],
  ["English", en, "“Allow reads”"],
])("is named as in its menu, in %s", (_, S, quoted) => {
  const name = S.chat.approvalModeNames["read-only"]!;
  expect(quoted).toContain(name);
  expect(S.company.approvalModes["read-only"]).toBe(name);
  const pointing = Object.entries(S.agent)
    .filter(([key]) => /^mcpPermission(Read|ReadWrite)Description$|^mcpPermissionHint$/.test(key))
    .map(([, words]) => words as string);
  expect(pointing).toHaveLength(3);
  for (const words of pointing) expect(words).toContain(quoted);
});
