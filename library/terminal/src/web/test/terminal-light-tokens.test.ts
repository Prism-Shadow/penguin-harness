/** A light terminal in a dark app is drawn in the kit's own light values. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { LIGHT_TOKENS } from "../terminal-appearance";

it("holds the kit's light value of every token it sets", () => {
  const css = readFileSync(
    new URL("../../../../../packages/kit/src/styles/tokens.css", import.meta.url),
    "utf8",
  );
  const light = new Map<string, string>();
  for (const [, block] of css.matchAll(/^:root \{\n([\s\S]*?)^\}/gm))
    for (const [, name, value] of block!.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm))
      light.set(name!, value!);
  const valueOf = (name: string): string | undefined => {
    const value = light.get(name);
    const other = /^var\((--[\w-]+)\)$/.exec(value ?? "")?.[1];
    return other === undefined ? value : valueOf(other);
  };
  const { colorScheme, ...tokens } = LIGHT_TOKENS as Record<string, string>;
  expect(colorScheme).toBe("light");
  expect(tokens).toEqual(
    Object.fromEntries(Object.keys(tokens).map((name) => [name, valueOf(name)])),
  );
});
