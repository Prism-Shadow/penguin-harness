// @vitest-environment jsdom
/**
 * The new Server page's proxy (pages/server/proxy.tsx), against the admin settings fake.
 *
 * - A flipped switch is on at once and goes back when its write is refused.
 * - A password is nowhere on the page, while Save sends the address with it.
 * - The box takes keys while its Save is on its way; what is typed then stays, as an edit.
 * - Nobody is asked, and no provider is listed, before the test is pressed; then every provider is
 *   asked once, and each result stands beside its provider, a failure in words. One whose request
 *   failed was not measured, and says so; when all of them failed, nobody is listed.
 * - Results stay when the commands' switch is flipped, which is not their way, and go when the
 *   app's is.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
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

/** `lost`: the providers whose request never reaches this server. */
async function openPage({ lost = [] }: { lost?: readonly string[] } = {}) {
  const server = adminSettingsServer(
    { ...STORED_SETTINGS, proxyUrl: "http://me:secret@10.0.0.2:3128", proxyForAgent: true },
    {
      targets: TARGETS,
      answer: (provider) => {
        if (lost.includes(provider)) throw new TypeError("Failed to fetch");
        return {
          ...TARGETS.find((t) => t.provider === provider)!,
          ...(provider === "gemini"
            ? { outcome: "timeout" as const, ms: 5000 }
            : { outcome: "reachable" as const, ms: 187, status: 401 }),
        };
      },
    },
  );
  await mount(h(ServerProxy));
  await waitFor(() => document.querySelector('input[aria-label="Proxy address"]:enabled') !== null);
  await settle();
  return server;
}

const providers = () =>
  [...document.querySelectorAll('[aria-label="Model providers"] li')].map((li) => li.textContent);
const probed = (server: ReturnType<typeof adminSettingsServer>) =>
  server.fetch.requests
    .filter((r) => r.method === "POST" && r.path.includes("/proxy-probe/"))
    .map((r) => r.path.split("/").pop());

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
});

describe("the switches", () => {
  it("are on at once, and back when the write is refused", async () => {
    const server = await openPage();
    const checked = () => switchNamed(FOR_APP).getAttribute("aria-checked");
    server.hold();
    await click(switchNamed(FOR_APP));
    expect(checked()).toBe("false");
    await run(() => server.release());
    await settle();
    expect(checked()).toBe("false");
    server.refuseNext(500, "internal");
    await click(switchNamed(FOR_APP));
    await settle();
    expect(checked()).toBe("false");
  });
});

describe("a password in the address", () => {
  it("is nowhere on the page, and is saved with the address", async () => {
    const server = await openPage();
    const box = field("Proxy address");
    expect(box.value).toBe(`http://me:${PASSWORD_MASK}@10.0.0.2:3128`);
    expect(document.documentElement.outerHTML).not.toContain("secret");
    // One stroke too many, then the host put right.
    await type(box, `http://me:${PASSWORD_MASK}10.0.0.2:3128`);
    expect(box.value).toBe(`http://me:${PASSWORD_MASK}10.0.0.2:3128`);
    await type(box, `http://me${PASSWORD_MASK}@10.0.0.3:3128`);
    await click(button("Save"));
    expect(server.puts()).toEqual([]);
    expect(document.documentElement.outerHTML).not.toContain("secret");
    await type(box, `http://me:${PASSWORD_MASK}@10.0.0.3:3128`);
    await click(button("Save"));
    await settle();
    expect(server.puts()).toEqual([{ proxyUrl: "http://me:secret@10.0.0.3:3128" }]);
    expect(document.documentElement.outerHTML).not.toContain("secret");
  });
});

describe("Save", () => {
  it("sends nothing, and says so, when a password would become another part of the address", async () => {
    const server = await openPage();
    await type(field("Proxy address"), "socks5://me:#Other1@10.0.0.2:1080");
    await click(button("Save"));
    await settle();
    expect(server.puts()).toEqual([]);
    expect(field("Proxy address").getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain("The password goes between");
    expect(document.documentElement.outerHTML).not.toContain("Other1");
  });

  it("takes the saved password for a mask that comes back into an emptied box", async () => {
    const server = await openPage();
    const box = field("Proxy address");
    await type(box, "");
    await type(box, `http://me:${PASSWORD_MASK}@10.0.0.4:3128`);
    await click(button("Save"));
    await settle();
    expect(server.puts()).toEqual([{ proxyUrl: "http://me:secret@10.0.0.4:3128" }]);
  });

  it("takes the password typed last for a mask that comes back, not the saved one", async () => {
    const server = await openPage();
    const box = field("Proxy address");
    await type(box, "http://me:newer@10.0.0.2:3128");
    const shown = box.value;
    await type(box, "");
    await type(box, shown);
    await click(button("Save"));
    await settle();
    expect(server.puts()).toEqual([{ proxyUrl: "http://me:newer@10.0.0.2:3128" }]);
  });

  it("keeps what is typed while it is on its way, as an edit", async () => {
    const server = await openPage();
    const box = field("Proxy address");
    await type(box, "http://10.0.0.5:3128");
    server.hold();
    await click(button("Save"));
    expect(box.readOnly).toBe(false);
    await type(box, "http://10.0.0.5:312");
    await run(() => server.release());
    await settle();
    expect(box.value).toBe("http://10.0.0.5:312");
    await click(button("Save"));
    await settle();
    expect(server.puts()).toEqual([
      { proxyUrl: "http://10.0.0.5:3128" },
      { proxyUrl: "http://10.0.0.5:312" },
    ]);
  });

  it("keeps a password typed while it is on its way for a mask that comes back later", async () => {
    const server = await openPage();
    const box = field("Proxy address");
    await type(box, "http://me:newer@10.0.0.2:3128");
    server.hold();
    await click(button("Save"));
    await type(box, "http://me:newest@10.0.0.2:3128");
    const shown = box.value;
    await type(box, "");
    await run(() => server.release());
    await settle();
    expect(box.value).toBe("");
    await type(box, shown);
    await click(button("Save"));
    await settle();
    expect(server.puts().at(-1)).toEqual({ proxyUrl: "http://me:newest@10.0.0.2:3128" });
    expect(document.documentElement.outerHTML).not.toMatch(/newer|newest/);
  });
});

describe("the test", () => {
  it("asks nobody before it is pressed, then says each result at its provider", async () => {
    const server = await openPage();
    expect(probed(server)).toEqual([]);
    expect(document.body.textContent).toContain("Not tested yet");
    expect(providers()).toEqual([]);
    await click(button("Test"));
    await waitFor(() => !document.body.textContent!.includes("Testing"));
    expect(probed(server)).toEqual(["openai", "gemini", "deepseek"]);
    expect(providers()).toEqual(["OpenAI187 ms", "GeminiTimed out", "DeepSeek187 ms"]);
    expect(document.body.textContent).toContain("2 of 3 answered");
  });

  it("says that a provider whose request failed was not measured", async () => {
    await openPage({ lost: ["deepseek"] });
    await click(button("Test"));
    await waitFor(() => !document.body.textContent!.includes("Testing"));
    expect(providers()).toEqual(["OpenAI187 ms", "GeminiTimed out", "DeepSeekNot measured"]);
    expect(document.body.textContent).toContain("1 of 3 answered");
  });

  it("lists nobody when every request failed", async () => {
    const server = await openPage({ lost: TARGETS.map((t) => t.provider) });
    await click(button("Test"));
    await waitFor(() => !document.body.textContent!.includes("Testing"));
    expect(probed(server)).toHaveLength(3);
    expect(providers()).toEqual([]);
    expect(document.body.textContent).toContain("Not tested yet");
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
    expect(providers()).toEqual([]);
  });
});
