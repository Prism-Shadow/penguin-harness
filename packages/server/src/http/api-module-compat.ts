/**
 * The old `ApiModule` name, kept as an export alias for installed runtimes (server restack:
 * ApiModule split into thin domain modules). The HTTP surface's group moved to
 * `HttpCoreModule`, but the RUNTIME is not pushable: an installation still running the
 * build before the split reads every generation's HTTP surface as `ApiModule` / `Http`
 * (hmr/upgrade-seam.ts and src/app.ts as they shipped), so this generation answers under
 * that name too — the same one-name-behind contract the browser module keeps
 * (hmr/legacy-browser.ts). The alias forwards to the real surface; it serves no routes of
 * its own.
 *
 * Compatibility code, kept until 1.0 like the repo's other compatibility code
 * (changelog/0.2.19/2026-11-19-backward-compatibility.md).
 */
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import { HttpCoreModule } from "./platform.js";
import type { Http } from "./app.js";

@Module({ name: "ApiModule" })
export class ApiModuleCompat {
  @Use(HttpCoreModule) private readonly surface!: Http;
  @Provide() Http!: Http;
  setup(): void {
    // The real surface, one group over: the same object the current name resolves to.
    this.Http = this.surface;
  }
}
