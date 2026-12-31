import { isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import { isHtmlFile, withPageAudio } from "@prismshadow/penguin-library-http/page-audio";
import { entries, type DirFs } from "./files.js";
import { withUiRuntime } from "./page-html.js";
import { isPageSdkName, pageSdkFile } from "./page-sdk.js";
import { servable, UI_RUNTIME_DIR, type UiRuntime } from "./ui-runtime.js";
import type { WorkbenchFs } from "./workbench.js";

export { PhysicalFs, MemoryFs, type Fs, type DirFs, type DirEntry, walkDir } from "./files.js";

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
      if (host && name.startsWith("sdk/ui/"))
        return (await host.runtime()?.file(name.slice(7)))?.body ?? null;
      if (host && name.startsWith("sdk/")) {
        const key = name.slice(4);
        return isPageSdkName(key) ? (await pageSdkFile(key)).body : null;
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
      const html = new TextDecoder().decode(file);
      return Buffer.from(
        withPageAudio(
          runtime ? withUiRuntime(html, name.split("/").length - 2, runtime.manifest) : html,
        ),
      );
    },
    async readDir(dir) {
      const children = new Map<string, boolean>();
      if (dir === ".") {
        children.set("ui", true);
        if (host) children.set("sdk", true);
        if (await web.read(css)) children.set(css, false);
      } else if (!isSafeRelPath(dir)) return [];
      else if (dir === "ui" || dir.startsWith("ui/")) {
        for (const e of await source.readDir(dir)) children.set(e.name, e.isDirectory());
        const build = await host?.build();
        if (build) {
          for (const e of await source.readDir(build + "/" + dir)) {
            if (!children.has(e.name) && (e.isDirectory() || e.name.endsWith(".js")))
              children.set(e.name, e.isDirectory());
          }
        }
      } else if (host && dir === "sdk") {
        children.set("amsp.js", false);
        children.set("workbench.js", false);
        if (host.runtime()) children.set("ui", true);
      } else if (host && (dir === "sdk/ui" || dir.startsWith("sdk/ui/"))) {
        const runtime = host.runtime();
        const prefix = dir.slice(7);
        if (!runtime || (prefix && !servable(runtime.manifest, prefix))) return [];
        for (const e of await web.readDir(UI_RUNTIME_DIR + dir.slice(6))) {
          if (servable(runtime.manifest, prefix ? prefix + "/" + e.name : e.name))
            children.set(e.name, e.isDirectory());
        }
      }
      return entries(children);
    },
  };
}
