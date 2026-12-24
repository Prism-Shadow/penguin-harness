// @vitest-environment jsdom
/**
 * The new Server page's proxy (pages/server/proxy.tsx), against the admin settings fake.
 *
 * - The picture shows who goes through the proxy, and a flipped switch is seen in it while its
 *   write is still on the way; a refused write puts it back.
 * - It shows the saved address, and a password in neither the picture nor the box nor anywhere
 *   else on the page, while Save sends the address with it.
 * - Nobody is asked before the test is pressed; then every provider is asked once, and each result
 *   stands beside its provider, a failure in words.
 * - Results stay when the commands' switch is flipped, which is not their way, and go when the
 *   app's is.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { toastStore } from "@prismshadow/penguin-ui";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import {
  STORED_SETTINGS,
  adminSettingsServer,
} from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  field,
  mount,
  run,
  settle,
  switchNamed,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { PASSWORD_MASK } from "../proxy-address";
import { ServerProxy } from "../pages/server/proxy";

const FOR_APP = "The app itself uses the proxy";
const FOR_AGENTS = "The Agents’ commands use the proxy";
const TARGETS = (["openai", "gemini", "deepseek"] as const).map((provider) => ({
  provider,
  url: `https://${provider}.example/models`,
}));

async function openPage(proxyUrl: string | null = "http://me:secret@10.0.0.2:3128") {
  const server = adminSettingsServer(
    { ...STORED_SETTINGS, proxyUrl, proxyForAgent: true },
    {
      targets: TARGETS,
      answer: (provider) => ({
        ...TARGETS.find((t) => t.provider === provider)!,
        ...(provider === "gemini"
          ? { outcome: "timeout" as const, ms: 5000 }
          : { outcome: "reachable" as const, ms: 187, status: 401 }),
      }),
    },
  );
  await mount(h(ServerProxy));
  await waitFor(() => document.querySelector('input[aria-label="Proxy address"]:enabled') !== null);
  await settle();
  return server;
}

/** Which way each line of the picture goes; every drawing of it says the same. */
function ways(who: string): string[] {
  const shown = document.querySelectorAll(`[data-line="${who}"][data-shown]`);
  return [...new Set([...shown].map((line) => line.getAttribute("data-way")!))];
}
const picture = () => document.querySelector('[data-slot="proxy-route"]')!.textContent!;
const providers = () =>
  [...document.querySelectorAll('[aria-label="Model providers"] li')].map((li) => li.textContent);
const probed = (server: ReturnType<typeof adminSettingsServer>) =>
  server.fetch.requests
    .filter((r) => r.method === "POST" && r.path.includes("/proxy-probe/"))
    .map((r) => r.path.split("/").pop());

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
beforeEach(() => toastStore.setState({ items: [] }));
afterEach(async () => {
  await unmountAll();
});

describe("the picture", () => {
  it("follows a switch before the server has answered", async () => {
    const server = await openPage();
    expect([ways("app"), ways("agents")]).toEqual([["proxied"], ["proxied"]]);
    server.hold();
    await click(switchNamed(FOR_AGENTS));
    expect([ways("app"), ways("agents")]).toEqual([["proxied"], ["direct"]]);
    expect(picture()).toContain("Direct");
    await run(() => server.release());
    await settle();
    expect(ways("agents")).toEqual(["direct"]);
  });

  it("goes back with a refused switch", async () => {
    const server = await openPage();
    server.refuseNext(500, "internal");
    await click(switchNamed(FOR_APP));
    await settle();
    expect(ways("app")).toEqual(["proxied"]);
  });

  it("shows the system's proxy when no address is saved, and the new one once it is", async () => {
    await openPage(null);
    expect(picture()).toContain("System proxy");
    await type(field("Proxy address"), "10.0.0.9:1");
    expect(picture()).not.toContain("10.0.0.9");
    await click(button("Save"));
    await settle();
    expect(picture()).toContain("10.0.0.9:1");
  });
});

describe("a password in the address", () => {
  it("is nowhere on the page, and is saved with the address", async () => {
    const server = await openPage();
    const box = field("Proxy address");
    expect(box.value).toBe(`http://me:${PASSWORD_MASK}@10.0.0.2:3128`);
    expect(document.documentElement.outerHTML).not.toContain("secret");
    expect(picture()).toContain("10.0.0.2:3128");
    expect(picture()).not.toContain("me:");
    await type(box, `http://me:${PASSWORD_MASK}@10.0.0.3:3128`);
    await click(button("Save"));
    await settle();
    expect(server.puts()).toEqual([{ proxyUrl: "http://me:secret@10.0.0.3:3128" }]);
    expect(document.documentElement.outerHTML).not.toContain("secret");
  });
});

describe("the test", () => {
  it("asks nobody before it is pressed, then says each result at its provider", async () => {
    const server = await openPage();
    expect(probed(server)).toEqual([]);
    expect(document.body.textContent).toContain("Not tested yet");
    expect(providers()).toEqual(["OpenAI", "Gemini", "DeepSeek"]);
    await click(button("Test"));
    await waitFor(() => !document.body.textContent!.includes("Testing"));
    expect(probed(server)).toEqual(["openai", "gemini", "deepseek"]);
    expect(providers()).toEqual(["OpenAI187 ms", "GeminiTimed out", "DeepSeek187 ms"]);
    expect(document.body.textContent).toContain("2 of 3 answered");
  });

  it("keeps its results for the commands' switch and drops them for the app's", async () => {
    await openPage();
    await click(button("Test"));
    await waitFor(() => document.body.textContent!.includes("2 of 3 answered"));
    await click(switchNamed(FOR_AGENTS));
    await settle();
    expect(providers()[0]).toBe("OpenAI187 ms");
    await click(switchNamed(FOR_APP));
    await settle();
    expect(providers()[0]).toBe("OpenAI");
  });
});
