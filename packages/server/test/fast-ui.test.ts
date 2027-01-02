import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WEB_APP_CSP } from "@prismshadow/penguin-library-http/page-csp";
import { createFastUiResponder } from "../src/hmr/fast-ui.js";

const dirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-fast-ui-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("createFastUiResponder", () => {
  it("serves index.html with CSP, hashed assets, SPA routes, 304 ETag, and cached plugin modules", async () => {
    const root = makeTempDir();
    const webDist = path.join(root, "web-dist");
    fs.mkdirSync(path.join(webDist, "assets"), { recursive: true });
    fs.writeFileSync(path.join(webDist, "index.html"), "<!doctype html><div id='root'></div>");
    fs.writeFileSync(path.join(webDist, "assets", "app-abc123.js"), "console.log('ui');");

    const hash = "0123456789abcdef";
    const modDir = path.join(root, ".cache", "plugin-web", "_at_prismshadow__demo-plugin", hash);
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(path.join(modDir, ".ok"), hash);
    fs.writeFileSync(path.join(modDir, "index.js"), "export const ok = true;");

    const responder = createFastUiResponder(root, { PENGUIN_WEB_DIST: webDist });
    expect(responder).toBeDefined();

    // GET / -> 200 HTML with matching CSP and ETag
    const home = await responder!(
      new Request("http://localhost:3000/", { headers: { host: "localhost:3000" } }),
    );
    expect(home?.status).toBe(200);
    expect(home?.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(home?.headers.get("content-security-policy")).toBe(WEB_APP_CSP);
    expect(home?.headers.get("cache-control")).toBe("no-cache");
    const etag = home?.headers.get("etag");
    expect(etag).toMatch(/^W\/"\d+-\d+"$/);
    expect(await home?.text()).toContain("id='root'");

    // Conditional GET / with matching ETag -> 304
    const notModified = await responder!(
      new Request("http://localhost:3000/", {
        headers: { host: "localhost:3000", "if-none-match": etag! },
      }),
    );
    expect(notModified?.status).toBe(304);
    expect(notModified?.headers.get("content-security-policy")).toBe(WEB_APP_CSP);

    // SPA route fallback
    const spa = await responder!(
      new Request("http://localhost:3000/projects/123", { headers: { host: "localhost:3000" } }),
    );
    expect(spa?.status).toBe(200);
    expect(await spa?.text()).toContain("id='root'");

    // Hashed asset -> immutable
    const asset = await responder!(
      new Request("http://localhost:3000/assets/app-abc123.js", {
        headers: { host: "localhost:3000" },
      }),
    );
    expect(asset?.status).toBe(200);
    expect(asset?.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(asset?.headers.get("content-security-policy")).toBeNull();
    expect(await asset?.text()).toBe("console.log('ui');");

    // Cached scoped plugin web asset -> 200 immutable
    const modAsset = await responder!(
      new Request(
        `http://localhost:3000/assets/modules/@prismshadow/demo-plugin/${hash}/index.js`,
        { headers: { host: "localhost:3000" } },
      ),
    );
    expect(modAsset?.status).toBe(200);
    expect(modAsset?.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(modAsset?.headers.get("etag")).toBe(`"${hash}:index.js"`);
    expect(await modAsset?.text()).toBe("export const ok = true;");
  });

  it("fails closed (returns null) for API, preview, workbench app, modules.json, preview hosts, writes, and traversal", async () => {
    const root = makeTempDir();
    const webDist = path.join(root, "web-dist");
    fs.mkdirSync(webDist, { recursive: true });
    fs.writeFileSync(path.join(webDist, "index.html"), "<!doctype html>");

    const responder = createFastUiResponder(root, { PENGUIN_WEB_DIST: webDist })!;
    const cases = [
      new Request("http://localhost:3000/api/me", { headers: { host: "localhost:3000" } }),
      new Request("http://localhost:3000/preview/abc", { headers: { host: "localhost:3000" } }),
      new Request("http://localhost:3000/app/p/a/w", { headers: { host: "localhost:3000" } }),
      new Request("http://localhost:3000/assets/modules.json", {
        headers: { host: "localhost:3000" },
      }),
      new Request("http://127.0.0.1:3000/", { headers: { host: "127.0.0.1:3000" } }),
      new Request("http://[::1]:3000/", { headers: { host: "[::1]:3000" } }),
      new Request("http://localhost:3000/", {
        method: "POST",
        headers: { host: "localhost:3000" },
      }),
      new Request("http://localhost:3000/../secret.txt", { headers: { host: "localhost:3000" } }),
      new Request("http://localhost:3000/assets/missing.js", {
        headers: { host: "localhost:3000" },
      }),
    ];
    for (const req of cases) {
      expect(await responder(req)).toBeNull();
    }
  });

  it("disables fast UI when harness.json has an active pushed web archive or index.html is missing", () => {
    const root = makeTempDir();
    const webDist = path.join(root, "web-dist");
    expect(createFastUiResponder(root, { PENGUIN_WEB_DIST: webDist })).toBeUndefined();

    fs.mkdirSync(webDist, { recursive: true });
    fs.writeFileSync(path.join(webDist, "index.html"), "<!doctype html>");
    fs.writeFileSync(
      path.join(root, "harness.json"),
      JSON.stringify({ current: "v1", versions: { v1: { web: { file: "web.tar.gz" } } } }),
    );
    expect(createFastUiResponder(root, { PENGUIN_WEB_DIST: webDist })).toBeUndefined();
  });
});
