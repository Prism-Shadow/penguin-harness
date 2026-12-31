import { isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import { isHtmlFile, withPageAudio } from "@prismshadow/penguin-library-http/page-audio";
import type { DirFs } from "./files.js";
import { withUiRuntime } from "./page-html.js";
import { isPageSdkName, pageSdkFile } from "./page-sdk.js";
import { servable, UI_RUNTIME_DIR, type UiRuntime } from "./ui-runtime.js";
import type { WorkbenchFs } from "./workbench.js";

export { PhysicalFs, MemoryFs, type Fs, type DirFs } from "./files.js";

const css = "workbench-ui.css";

/** Kit supplies only the package and stylesheet. An installed page can also use the Harness SDK and TSX output. */
export function workbenchFs(
  source: DirFs,
  web: DirFs,
  host?: { build(): Promise<string | null>; runtime(): UiRuntime | null },
): WorkbenchFs {
  return {
    async read(name) {
      if (!isSafeRelPath(name)) return null;
      if (name === css) return web.read(css);
      if (host && name.startsWith("sdk/ui/")) return host.runtime()?.file(name.slice(7)) ?? null;
      if (host && name.startsWith("sdk/")) {
        const key = name.slice(4);
        return isPageSdkName(key) ? pageSdkFile(key) : null;
      }
      if (!name.startsWith("ui/")) return null;
      let file = await source.read(name);
      if (!file && host && name.endsWith(".js")) {
        const build = await host.build();
        if (build) file = await source.read(build + "/" + name);
      }
      if (!file) return null;
      if (!host || !isHtmlFile(name)) return file;
      const runtime = (await host.build()) && host.runtime();
      const html = Buffer.from(file.body).toString("utf8");
      return {
        body: Buffer.from(
          withPageAudio(
            runtime ? withUiRuntime(html, name.split("/").length - 2, runtime.manifest) : html,
          ),
        ),
      };
    },
    async paths() {
      const names = new Set((await source.paths("ui")).map((rel) => "ui/" + rel));
      if (await web.read(css)) names.add(css);
      if (host) {
        const build = await host.build();
        if (build)
          for (const rel of await source.paths(build + "/ui"))
            if (rel.endsWith(".js")) names.add("ui/" + rel);
        names.add("sdk/amsp.js");
        names.add("sdk/workbench.js");
        const runtime = host.runtime();
        if (runtime) {
          const paths = await web.paths(UI_RUNTIME_DIR);
          for (const rel of paths) if (servable(runtime.manifest, rel)) names.add("sdk/ui/" + rel);
        }
      }
      return [...names].sort();
    },
  };
}
