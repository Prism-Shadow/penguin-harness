/**
 * - Given the published nightly index, prefer the project copy before the public proxy.
 *   URLs with delegated access must stay on their original host, including relative assets
 *   when the current index came from a mirror.
 * - Given a working origin, a read never contacts a mirror. An unreachable origin gives
 *   the mirror a turn without waiting for the origin's own retries.
 * - Given a slow index, a valid mirror can win before the origin times out. A late origin
 *   cannot overwrite the winner's ETag or asset base. A broken mirror leaves the origin alive.
 * - Given an alternative download address, only a missing connection is cut short.
 * - Given an official npm registry outage, only a successful preflight selects a mirror
 *   for that install. Private registries, authentication and missing versions stay on npm.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { fakeFetch, fetchFailed, jsonResponse } from "./fixtures/fetch.js";
import {
  httpPluginRegistry,
  NIGHTLY_INDEX_URL,
  pluginProxyMirrors,
} from "@prismshadow/penguin-library-plugin/registry";
import { fetchFirst } from "@prismshadow/penguin-library-plugin/registry-fetch";
import { PluginInstallError, type NpmRun } from "@prismshadow/penguin-library-plugin/install";
import {
  indexMirrorRules,
  mirrorRulesOf,
  setIndexMirrors,
} from "@prismshadow/penguin-library-plugin/mirror-settings";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin/packages";
import { installNamedOrChanneled } from "../src/routes/plugins-installed.js";

const source = "https://github.com/owner/repo/releases/download/nightly/index.json";
const mirror = "https://mirror.example/index.json";
const addresses = [source, mirror];
function delayedResponse() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const roots: string[] = [];
const original = indexMirrorRules();

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  setIndexMirrors(original);
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

it("prefers the publisher’s Pages copy when GitHub releases are unreachable", async () => {
  const rules = mirrorRulesOf(["github-proxy"]);
  const pages = "https://prism-shadow.github.io/penguin-harness-plugins/index.json";
  const fake = fakeFetch(({ url }) => {
    if (url !== pages) throw fetchFailed("UND_ERR_CONNECT_TIMEOUT");
    return jsonResponse([]);
  });
  const registry = httpPluginRegistry(
    [NIGHTLY_INDEX_URL, ...pluginProxyMirrors(NIGHTLY_INDEX_URL, rules)],
    fake.fetch,
  );
  await registry.index();
  expect(fake.calls.map((c) => c.url)).toEqual([NIGHTLY_INDEX_URL, pages]);
  expect(registry.source).toBe(NIGHTLY_INDEX_URL);
});

it("does not copy URL credentials or query parameters to a public mirror", () => {
  const rules = mirrorRulesOf(["github-proxy", "npm-registry"]);
  expect(pluginProxyMirrors(source + "?token=secret", rules)).toEqual([]);
  expect(pluginProxyMirrors("https://user:pass@registry.npmjs.org/pkg", rules)).toEqual([]);
});

it("keeps relative asset queries on the publisher even when a mirror served the index", async () => {
  const rules = mirrorRulesOf(["github-proxy"]);
  const [proxy] = pluginProxyMirrors(source, rules);
  const pin = "sha512-" + createHash("sha512").update("example").digest("base64");
  const entry = {
    name: "@example/plugin",
    version: "1.0.0",
    description: "Example",
    authors: ["Example"],
    license: "MIT",
    readme: "docs/readme.md?revision=demo",
    readmeIntegrity: pin,
    icon: "assets/icon.svg?revision=demo",
    iconIntegrity: pin,
  };
  const fake = fakeFetch(({ url }) => {
    if (url === source) throw fetchFailed("ECONNRESET");
    return url === proxy ? jsonResponse([entry]) : new Response(null, { status: 404 });
  });
  const registry = httpPluginRegistry([source, proxy!], { fetchImpl: fake.fetch, mirrors: rules });
  await registry.index();
  expect(registry.effectiveBase?.()).toBe(proxy);
  expect(await registry.readme(entry.name)).toBeNull();
  expect(await registry.icon!(entry.name)).toBeNull();
  expect(fake.calls.map((call) => call.url)).toEqual([
    source,
    proxy,
    new URL(entry.readme, source).href,
    new URL(entry.icon, source).href,
  ]);
});

it("does not contact a mirror for a prompt response", async () => {
  const fake = fakeFetch(() => jsonResponse([]));
  await httpPluginRegistry(addresses, fake.fetch).index();
  expect(fake.calls.map((c) => c.url)).toEqual([source]);
});

it("reaches the mirror on the first connection failure", async () => {
  const fake = fakeFetch(({ url }) => {
    if (url === source) throw fetchFailed("ECONNRESET");
    return jsonResponse([]);
  });
  await httpPluginRegistry(addresses, { fetchImpl: fake.fetch, delay: async () => {} }).index();
  expect(fake.calls.map((c) => c.url)).toEqual(addresses);
});

it("cancels a slow origin and revalidates only the winning document", async () => {
  vi.useFakeTimers();
  const late = delayedResponse();
  const fake = fakeFetch(({ url }, i) => {
    if (url === source) return late.promise;
    if (i === 1) return jsonResponse([], 200, { etag: '"mirror"' });
    return new Response(null, { status: 304 });
  });
  const registry = httpPluginRegistry(addresses, fake.fetch);
  const read = registry.index();
  await vi.advanceTimersByTimeAsync(500);
  expect(fake.calls.map((c) => c.url)).toEqual([source]);
  await vi.advanceTimersByTimeAsync(500);
  const entries = await read;
  expect(fake.calls[0]?.init?.signal?.aborted).toBe(true);
  late.resolve(jsonResponse([], 200, { etag: '"obsolete"' }));
  await vi.advanceTimersByTimeAsync(0);
  expect(await registry.index()).toBe(entries);
  expect(registry.effectiveBase?.()).toBe(mirror);
  expect(fake.calls.map((c) => c.url)).toEqual([source, mirror, mirror]);
  expect(fake.calls[2]?.headers.get("if-none-match")).toBe('"mirror"');
});

it("keeps a slow valid index in contention when a faster mirror serves HTML", async () => {
  vi.useFakeTimers();
  const origin = delayedResponse();
  const fake = fakeFetch(({ url }) =>
    url === source ? origin.promise : new Response("<html>throttled</html>"),
  );
  const registry = httpPluginRegistry(addresses, fake.fetch);
  const read = registry.index();
  await vi.advanceTimersByTimeAsync(1000);
  expect(fake.calls.map((c) => c.url)).toEqual(addresses);
  origin.resolve(jsonResponse([]));
  expect(await read).toEqual([]);
  expect(registry.effectiveBase?.()).toBe(source);
});

it("releases the connection budget for a body that already started", async () => {
  vi.useFakeTimers();
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const fake = fakeFetch(() => new Response(stream.readable));
  const bytes = fetchFirst(
    addresses,
    { fetch: fake.fetch, timeoutMs: 15000, maxBytes: 1024 },
    { take: (b) => b },
  );
  await vi.advanceTimersByTimeAsync(3000);
  expect(fake.calls[0]?.init?.signal?.aborted).toBe(false);
  await writer.write(new Uint8Array([42]));
  await writer.close();
  expect(await bytes).toEqual(new Uint8Array([42]));
  expect(fake.calls).toHaveLength(1);
});

it("tries the next download address promptly when the first never connects", async () => {
  vi.useFakeTimers();
  const fake = fakeFetch(({ url, init }) =>
    url === mirror
      ? new Response("ok")
      : new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
            once: true,
          });
        }),
  );
  const bytes = fetchFirst(
    addresses,
    { fetch: fake.fetch, timeoutMs: 15000, maxBytes: 1024 },
    { take: (b) => b },
  );
  await vi.advanceTimersByTimeAsync(3000);
  expect(fake.calls.map((c) => c.url)).toEqual(addresses);
  expect(new TextDecoder().decode(await bytes)).toBe("ok");
});

const official = "https://registry.npmjs.org/";
const mirrorArg = "--registry=https://registry.npmmirror.com";
const defaults = `registry=${official}\n@demo:registry=undefined`;

async function npmCase(config: string, reason: PluginInstallError["reason"] = "unreachable") {
  vi.stubEnv("npm_config_registry", undefined);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mirror-install-"));
  roots.push(root);
  const commands: string[][] = [];
  const npm: NpmRun = async (_prefix, args) => {
    if (args.includes("config")) return config;
    commands.push([...args]);
    if (args.includes("view") && !args.includes(mirrorArg)) {
      throw Object.assign(new PluginInstallError("first source"), { reason });
    }
    return "";
  };
  const packages = new NpmPluginPackages({
    locate: () => ({ found: true }),
    npm,
    fetch: () => fetch,
  });
  const install = () =>
    installNamedOrChanneled(
      root,
      { kind: "name", name: "@demo/app", spec: "@demo/app" },
      {
        check: packages.check.bind(packages),
        install: packages.install.bind(packages),
        installChannel: packages.installChannel.bind(packages),
      },
    );
  return { commands, install, packages, root };
}

it("runs npm install once against the mirror that passed this preflight", async () => {
  setIndexMirrors(mirrorRulesOf(["npm-registry"]));
  const { commands, install, packages, root } = await npmCase(defaults);
  await install();
  expect(
    commands.map((args) => [args.includes("view") ? "check" : "install", args.includes(mirrorArg)]),
  ).toEqual([
    ["check", false],
    ["check", true],
    ["install", true],
  ]);
  await packages.install(root, "@demo/other");
  expect(commands.at(-1)).not.toContain(mirrorArg);
});

it.each([
  [
    "custom registry",
    "registry=https://packages.example/\n@demo:registry=undefined",
    "unreachable",
  ],
  [
    "private scope",
    `registry=${official}\n@demo:registry=https://packages.example/`,
    "unreachable",
  ],
  ["unknown registry", "", "unreachable"],
  ["missing version", defaults, "unavailable"],
  ["authentication", defaults, "other"],
] as const)("does not forward a %s failure to a public mirror", async (_name, config, reason) => {
  setIndexMirrors(mirrorRulesOf(["npm-registry"]));
  const { commands, install } = await npmCase(config, reason);
  await install().catch(() => undefined);
  expect(commands[0]).toContain("view");
  expect(commands.flat()).not.toContain(mirrorArg);
});
