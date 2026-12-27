/**
 * The browser-automation plugin, for the browser suites that boot the real App: its server module
 * as the runtime loads it, and the few internals those suites drive directly. The one file in the
 * host's tests that reaches into the plugin's sources.
 *
 * The module classes come from the plugin's sources, paired with the manifests of the table the
 * plugin's build generates (`plugins/browser-automation/ifaces.json`) — the pairing the loader
 * does for the built package — so a suite that also imports an internal shares one copy of it.
 */
import path from "node:path";
import { readPluginTable } from "@prismshadow/penguin-core";
import { moduleDefOf } from "@prismshadow/penguin-core/kernel";
import type { ModuleClass } from "@prismshadow/penguin-core/kernel";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import {
  BuiltinBrowserModule,
  ProcessShellPort,
} from "../../../../plugins/browser-automation/src/server/module.js";
import type { BrowserShellPort } from "../../../../plugins/browser-automation/src/server/shell-link.js";

export { FakeShell, tab } from "../../../../plugins/browser-automation/test/server/fake-shell.js";
export type { ExtensionSocket } from "../../../../plugins/browser-automation/src/server/extension-link.js";
export { PENGUIN_EXTENSION_ID } from "../../../../plugins/browser-automation/src/server/extension-origin.js";
export { ExtensionPairing } from "../../../../plugins/browser-automation/src/server/extension-pairing.js";
export { extensionUpgrade } from "../../../../plugins/browser-automation/src/server/extension-ws.js";
export { BuiltinBrowser } from "../../../../plugins/browser-automation/src/server/service.js";

const PLUGIN_DIR = path.resolve(import.meta.dirname, "../../../../plugins/browser-automation");

/**
 * A plugin host holding the browser's server module, for `createTestApp({ plugins })`. Given a
 * port, the module's shell-port node is that port's stand-in (a fake shell's, fake-shell.ts) —
 * built into the plugin's own subtree, which a test app's `nodes` stand-ins do not reach.
 */
export function browserPlugin(port?: BrowserShellPort): PluginHost {
  const table = readPluginTable(PLUGIN_DIR);
  if (table === null) throw new Error(`${PLUGIN_DIR} has no ifaces.json: build the plugin first`);
  const instances = new Map<ModuleClass, object>(
    port === undefined ? [] : [[ProcessShellPort, { current: () => port }]],
  );
  const host = new PluginHost();
  host.use({
    specifier: "@penguinharness/browser-automation",
    modules: [moduleDefOf(BuiltinBrowserModule, { manifests: table.manifests, instances })],
    replaces: [],
    ifaces: table.ifaces,
  });
  return host;
}

/** Subscribes to `GET /api/builtin-browser/events` over HTTP SSE and resolves once `hello` arrives. */
export async function subscribeBrowserEvents<T = unknown>(
  app: { request(input: string, init?: RequestInit): Response | Promise<Response> },
  cookie: string,
  out: T[],
  host = false,
): Promise<() => void> {
  const ac = new AbortController();
  const res = await app.request(
    host ? "/api/builtin-browser/events?host=1" : "/api/builtin-browser/events",
    { headers: { cookie }, signal: ac.signal },
  );
  if (res.status !== 200 || !res.body) {
    throw new Error(`GET /api/builtin-browser/events failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let ready!: () => void;
  const opened = new Promise<void>((r) => (ready = r));
  void (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        for (let sep = buf.indexOf("\n\n"); sep !== -1; sep = buf.indexOf("\n\n")) {
          const block = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
          if (!dataLine) continue;
          const parsed = JSON.parse(dataLine.slice(5).trim()) as { type?: string };
          if (parsed.type === "hello") ready();
          else out.push(parsed as T);
        }
      }
    } catch {
      // Closed on teardown.
    }
  })();
  await opened;
  return () => {
    ac.abort();
    void reader.cancel().catch(() => undefined);
  };
}
