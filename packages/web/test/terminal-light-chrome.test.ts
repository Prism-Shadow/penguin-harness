/** A light terminal in a dark app is drawn in the kit's own light values. */
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { useTerminalChrome } from "@prismshadow/penguin-library-terminal/web";

vi.mock("../src/state/theme", async (original) => ({
  ...(await original<typeof import("../src/state/theme")>()),
  useTheme: () => ({ dark: true, terminalDark: false }),
}));

it("holds the kit's light value of every token it sets", () => {
  const css = readFileSync(new URL("../../kit/src/styles/tokens.css", import.meta.url), "utf8");
  const light = new Map<string, string>();
  for (const [, block] of css.matchAll(/^:root \{\n([\s\S]*?)^\}/gm))
    for (const [, name, value] of block!.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm))
      light.set(name!, value!);
  const valueOf = (name: string): string | undefined => {
    const value = light.get(name);
    const other = /^var\((--[\w-]+)\)$/.exec(value ?? "")?.[1];
    return other === undefined ? value : valueOf(other);
  };
  const { colorScheme, ...tokens } = useTerminalChrome().root.style as Record<string, string>;
  expect(colorScheme).toBe("light");
  expect(Object.keys(tokens)).not.toEqual([]);
  expect(tokens).toEqual(
    Object.fromEntries(Object.keys(tokens).map((name) => [name, valueOf(name)])),
  );
});
