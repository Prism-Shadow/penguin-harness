import { Interface } from "@prismshadow/penguin-core/kernel";
import type { Opaque } from "@prismshadow/penguin-core/kernel";
import type { Context } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";

@Interface()
export abstract class HttpPolicy {
  abstract record(
    err: Opaque<"Error", Error>,
    context: Opaque<"HttpContext", Context<AppEnv>>,
  ): void;
  abstract uploadLimit(method: string, path: string): number | null;
}
