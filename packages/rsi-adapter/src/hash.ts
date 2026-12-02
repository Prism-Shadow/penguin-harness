/** One digest format for every `sha256:<hex>` value the adapter writes or compares. */
import { createHash } from "node:crypto";

export function sha256Prefixed(value: string | Buffer): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
