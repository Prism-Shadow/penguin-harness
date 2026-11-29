/**
 * The Vite plugin behind the RFC index's GitHub PR status records (`virtual:penguin-rfc-prs`),
 * powered by `artspec/vite` and configured via the repository root's `artspec.config.json`.
 */
import type { Plugin } from "vite";
import { artspecRfcPlugin } from "artspec/vite";

export function rfcPrStatus(options?: { offline?: boolean }): Plugin {
  const offline =
    options?.offline ??
    (process.env.PENGUIN_RFCS_OFFLINE === "1" || process.env.ARTSPEC_OFFLINE === "1");
  const force = process.env.PENGUIN_RFCS_REFRESH === "1" || process.env.ARTSPEC_REFRESH === "1";
  return artspecRfcPlugin({
    virtualId: "virtual:penguin-rfc-prs",
    offline,
    force,
  }) as unknown as Plugin;
}
