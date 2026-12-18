// @vitest-environment jsdom
/**
 * Concurrent installs through the real market over the Agent test server.
 *
 * - Given two downloads, when one card is filtered away or the layout changes, its run still
 *   finishes on the chosen Agent while another guide installs a different package.
 * - Given two streams reporting different amounts and logs, reopening and cancelling either
 *   guide only names its own server run.
 * - Given an install on the Agent, when a second one finishes first, both survive the replies.
 * - Given a single install in the background, a batch excludes it and its own busy row
 *   reopens the batch progress rather than starting a second install of the same package.
 * - Given an open queue, the selection bar disappears when empty and returns for available,
 *   selected or failed items.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { PluginIndexEntry, PluginItem } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import {
  AGENT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  field,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json } from "@prismshadow/penguin-web/test-helpers/fetch";

const published = (name: string): PluginIndexEntry => ({
  name: `@acme/${name}`,
  version: "1.0.0",
  title: name,
  description: `${name} tools`,
  authors: ["Acme"],
  license: "MIT",
  categories: ["office-productivity"],
});
const downloaded = (name: string) =>
  ({
    name,
    package: `@acme/${name}`,
    description: `${name} tools`,
    version: "1.0.0",
    title: name,
    category: "office-productivity",
    source: "installed",
    skills: [{ name: `${name}-skill`, description: name, version: "2026.10.01.1" }],
    hooks: [],
    mcpServers: [],
  }) as unknown as PluginItem;
const marketServer = () =>
  agentServer(undefined, {
    registry: [published("charts"), published("notes")],
    serverInstalls: { "@acme/charts": downloaded("charts"), "@acme/notes": downloaded("notes") },
  });
const action = (name: string) =>
  document.querySelector<HTMLButtonElement>(`[data-plugin="${name}"] [data-market-action]`);
const control = (name: string) => document.querySelector<HTMLElement>(`[data-testid="${name}"]`)!;
const kind = (name: string) => action(name)?.getAttribute("data-market-action");
const runDone = () => {
  const steps = [...topDialog().querySelectorAll("li[data-step]")];
  return steps.length > 0 && steps.every((li) => li.getAttribute("data-state") === "done");
};
const background = () => click(buttonIn(topDialog(), en.plugins.installModel.background));
const finish = () => click(buttonIn(topDialog(), en.plugins.installModel.finish));

async function openMarket() {
  await mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
  await waitFor(() => kind("charts") === "install" && kind("notes") === "install", 40);
}

async function start(name: string) {
  await click(action(name)!);
  const install = () => topDialog().querySelector<HTMLButtonElement>("[data-guide-install]")!;
  await waitFor(() => !install().disabled, 40);
  await click(install());
}

describe("independent installs in the market", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("keeps the first guide working across search and layout changes while another install finishes", async () => {
    const server = marketServer();
    await openMarket();
    const first = server.holdNext(null, /\/plugins\/installed$/);
    await start("charts");
    await background();
    expect(kind("charts")).toBe("busy");
    expect(action("notes")!.disabled).toBe(false);
    await type(field(en.plugins.searchPlaceholder), "notes");
    expect(action("charts")).toBeNull();
    await start("notes");
    await waitFor(runDone, 40);
    await click(buttonIn(topDialog(), en.plugins.run.showLog));
    expect(topDialog().textContent).toContain("Installed @acme/notes");
    await finish();
    await click(button(en.plugins.cardsLayout));
    first.release();
    await waitFor(() => server.skillsOn(null, AGENT_ID).includes("charts-skill"), 40);
    await click(button(en.plugins.listLayout));
    await type(field(en.plugins.searchPlaceholder), "");
    await waitFor(() => kind("charts") === "open" && kind("notes") === "open", 40);
    expect(server.skillsOn(null, AGENT_ID)).toEqual(
      expect.arrayContaining(["charts-skill", "notes-skill"]),
    );
  });

  it("reopens each live stream with its own progress and cancels only the chosen request", async () => {
    const server = marketServer();
    await openMarket();
    const streams = new Map<string, ReadableStreamDefaultController<Uint8Array>>();
    const runs = new Map<string, string>();
    const cancelled: string[] = [];
    const event = (name: string, data: unknown) =>
      new TextEncoder().encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    server.fetch.answer(({ method, path, body }) => {
      if (method === "POST" && path.endsWith("/plugins/installed")) {
        const { run, specifier } = body as { run: string; specifier: string };
        const name = specifier.includes("charts") ? "charts" : "notes";
        runs.set(name, run);
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            streams.set(run, controller);
            controller.enqueue(event("run", { id: run, cancellable: true }));
            controller.enqueue(
              event("download", { received: name === "charts" ? 25 : 70, total: 100 }),
            );
            controller.enqueue(event("log", { line: `${name} download` }));
          },
        });
        return new Response(stream, { headers: { "content-type": "text/event-stream" } });
      }
      if (method === "DELETE" && path.includes("/runs/")) {
        const run = path.split("/").at(-1)!;
        cancelled.push(run);
        const stream = streams.get(run)!;
        stream.enqueue(
          event("error", { status: 409, code: "install_cancelled", message: "Cancelled" }),
        );
        stream.close();
        return json({}, 202);
      }
      return apiError(404, "not_found");
    });
    await start("charts");
    await background();
    await start("notes");
    await background();
    expect(kind("charts")).toBe("busy");
    expect(kind("notes")).toBe("busy");
    const cancel = async (name: string, percent: string) => {
      await click(action(name)!);
      expect(topDialog().textContent).toContain(percent);
      await click(buttonIn(topDialog(), en.plugins.run.showLog));
      expect(topDialog().textContent).toContain(`${name} download`);
      await click(topDialog().querySelector("button[data-guide-cancel]")!);
      await waitFor(
        () => topDialog().textContent?.includes(en.plugins.installModel.cancelledBody) === true,
        40,
      );
      await finish();
    };
    await cancel("charts", "25%");
    expect(cancelled).toEqual([runs.get("charts")]);
    expect(kind("notes")).toBe("busy");
    expect(kind("charts")).toBe("install");
    await cancel("notes", "70%");
    expect(cancelled).toEqual([runs.get("charts"), runs.get("notes")]);
    expect(streams.size).toBe(2);
  });

  it("keeps overlapping writes on one Agent when the second plugin finishes first", async () => {
    const server = agentServer(undefined, { library: [downloaded("charts"), downloaded("notes")] });
    await openMarket();
    const first = server.holdNext(null, /\/agents\/[^/]+\/plugins$/);
    await start("charts");
    await background();
    await start("notes");
    await waitFor(runDone, 40);
    await finish();
    expect(kind("charts")).toBe("busy");
    await click(action("charts")!);
    expect(topDialog().querySelector("[data-guide-page=installing]")).not.toBeNull();
    first.release();
    await waitFor(runDone, 40);
    await finish();
    await waitFor(() => kind("charts") === "open" && kind("notes") === "open", 40);
  });

  it("keeps single installs out of batches and reopens a folded queue from its active item", async () => {
    const server = marketServer();
    await openMarket();
    const single = server.holdNext(null, /\/plugins\/installed$/);
    await start("charts");
    await background();
    await click(document.querySelector("[data-market-more]")!);
    await click(control("batch-download-toggle"));
    expect(kind("charts")).toBe("busy");
    expect(kind("notes")).toBe("batch");
    await click(control("batch-select-all"));
    await click(control("batch-download-open"));
    const dock = control("batch-plugin-install-modal");
    expect(dock.textContent).toContain("notes");
    expect(dock.textContent).not.toContain("charts");
    expect(action("notes")!.disabled).toBe(true);
    expect(control("batch-download-bar")).toBeNull();
    const batch = server.holdNext(null, /\/plugins\/installed$/);
    await click(control("batch-install-confirm"));
    await waitFor(() => kind("notes") === "busy", 40);
    expect(control("batch-download-bar")).toBeNull();
    await click(control("batch-install-toggle-fold"));
    expect(dock.dataset.expanded).toBe("false");
    await click(action("notes")!);
    expect(dock.dataset.expanded).toBe("true");
    expect(document.querySelector("[data-guide-page]")).toBeNull();
    batch.release();
    await waitFor(() => dock.dataset.phase === "done", 40);
    expect(kind("charts")).toBe("busy");
    single.release();
    await waitFor(() => kind("charts") === "open", 40);
    expect(
      server.fetch.requests.filter(
        (r) => r.method === "POST" && r.path.endsWith("/plugins/installed"),
      ),
    ).toHaveLength(2);
  });

  it("keeps the selection bar for other items and restores it after a batch failure", async () => {
    const packages: Record<string, PluginItem> = {};
    agentServer(undefined, {
      registry: [published("charts"), published("notes")],
      serverInstalls: packages,
    });
    await openMarket();
    await click(document.querySelector("[data-market-more]")!);
    await click(control("batch-download-toggle"));
    await click(action("charts")!);
    await click(control("batch-download-open"));
    const dock = control("batch-plugin-install-modal");
    expect(control("batch-select-all")).not.toBeNull();
    await click(action("notes")!);
    await type(field(en.plugins.searchPlaceholder), "charts");
    const selected = en.plugins.installModel.batch.selectedCount(1);
    expect(control("batch-download-bar").textContent).toContain(selected);
    await click(button(en.plugins.installModel.batch.clearSelection));
    expect(control("batch-download-bar")).toBeNull();

    await click(control("batch-install-confirm"));
    await waitFor(() => dock.dataset.phase === "failed", 40);
    expect(control("batch-select-all")).not.toBeNull();
    packages["@acme/charts"] = downloaded("charts");
    await click(control("batch-install-retry"));
    await waitFor(() => dock.dataset.phase === "done", 40);
  });
});
