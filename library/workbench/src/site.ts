import fs from "node:fs/promises";
import path from "node:path";
import { containedFile, isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import { isHtmlFile, withPageAudio } from "@prismshadow/penguin-library-http/page-audio";
import { withUiRuntime } from "./page-html.js";
import { isPageSdkName, pageSdkFile } from "./page-sdk.js";
import { servable, UI_RUNTIME_DIR, type WebFiles, type UiRuntime } from "./ui-runtime.js";
import type { WorkbenchSite } from "./workbench.js";

const css = "workbench-ui.css";

async function files(root: string, prefix: string): Promise<string[]> {
  const dir = path.join(root, prefix);
  if (!(await fs.lstat(dir).catch(() => null))?.isDirectory()) return [];
  const entries = await fs.readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/"));
}

/** Kit supplies only the package and stylesheet. An installed page can also use the Harness SDK and TSX output. */
export function workbenchSite(
  dir: string,
  web: WebFiles,
  host?: { build(): Promise<string | null>; runtime(): UiRuntime | null },
): WorkbenchSite {
  const styles = async () =>
    web.kind === "mem" ? web.files.get(css) : await containedFile(web.dir, css);
  return {
    async read(name) {
      if (!isSafeRelPath(name)) return null;
      if (name === css) {
        const file = await styles();
        return file ? { body: typeof file === "string" ? await fs.readFile(file) : file } : null;
      }
      if (host && name.startsWith("sdk/ui/")) return host.runtime()?.file(name.slice(7)) ?? null;
      if (host && name.startsWith("sdk/")) {
        const key = name.slice(4);
        return isPageSdkName(key) ? pageSdkFile(key) : null;
      }
      if (!name.startsWith("ui/")) return null;
      let file = await containedFile(dir, name);
      if (!file && host && name.endsWith(".js")) {
        const build = await host.build();
        if (build) file = await containedFile(dir, path.posix.join(build, name));
      }
      if (!file) return null;
      const body = await fs.readFile(file);
      if (!host || !isHtmlFile(name)) return { body };
      const runtime = (await host.build()) && host.runtime();
      const html = body.toString("utf8");
      return {
        body: Buffer.from(
          withPageAudio(
            runtime ? withUiRuntime(html, name.split("/").length - 2, runtime.manifest) : html,
          ),
        ),
      };
    },
    async paths() {
      const names = new Set((await files(dir, "ui")).map((rel) => "ui/" + rel));
      if (await styles()) names.add(css);
      if (host) {
        const build = await host.build();
        if (build)
          for (const rel of await files(dir, build + "/ui"))
            if (rel.endsWith(".js")) names.add("ui/" + rel);
        names.add("sdk/amsp.js");
        names.add("sdk/workbench.js");
        const runtime = host.runtime();
        if (runtime) {
          const prefix = UI_RUNTIME_DIR + "/";
          const paths =
            web.kind === "mem"
              ? [...web.files.keys()]
                  .filter((k) => k.startsWith(prefix))
                  .map((k) => k.slice(prefix.length))
              : await files(web.dir, UI_RUNTIME_DIR);
          for (const rel of paths) if (servable(runtime.manifest, rel)) names.add("sdk/ui/" + rel);
        }
      }
      return [...names].sort();
    },
  };
}
