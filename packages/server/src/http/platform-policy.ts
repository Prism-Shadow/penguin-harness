import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { attributedProjectId } from "@prismshadow/penguin-library-http/attribution";
import { isAgentImport, MAX_PACKAGE_BYTES } from "@prismshadow/penguin-library-agent/agent-zip";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { Context } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { HttpPolicy } from "./policy.js";

@Component()
export class PlatformHttpPolicy implements HttpPolicy {
  @Use() private readonly errors!: Errors;
  @Use() private readonly access!: Access;
  record(err: Error, c: Context<AppEnv>): void {
    const projectId = attributedProjectId(c, { access: this.access });
    this.errors.record({
      source: "http",
      err,
      ...(projectId !== undefined ? { ctx: { projectId } } : {}),
    });
  }
  uploadLimit(method: string, path: string): number | null {
    return isAgentImport(method, path) ? MAX_PACKAGE_BYTES : null;
  }
}
