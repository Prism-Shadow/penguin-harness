import { expect, it } from "vitest";
import { kitUse } from "../src/kit-use.js";
import { scan } from "../src/scan.js";
import type { Surface } from "../src/types.js";

// The rules read code with its strings blanked: a page kept in a string is one long gap to them.
it.each<Surface>(["product", "app-tsx", "app-plain", "standalone"])(
  "a string of 40,000 letters costs no more than its length: %s",
  (surface) => {
    const long = "word ".repeat(8000);
    const text = [
      "export async function load() { try { await run(); } catch (e) { show(e.message); } }",
      `const page = \`${long}\`;`,
      `const raw = String.raw\`${long}\`;`,
      `const made = make(String\`${long}\` = 1);`,
      `export const other: string = "${long}";`,
      `const list = [\`${long}\`, String(page)];`,
      `el.style.color = \`${long}\`;`,
      `export const View = () => <p className={\`${long}\`} style={{ color: \`${long}\` }}>{page}</p>;`,
    ].join("\n");
    const files = [{ path: "library/x/src/web/a.tsx", text }];
    const started = process.cpuUsage().user;
    scan(files, { surface });
    kitUse(files, { from: "kit", components: new Set(["Card"]), slots: new Set() }, surface);
    expect((process.cpuUsage().user - started) / 1e6).toBeLessThan(3);
  },
  30_000,
);
