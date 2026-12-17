/**
 * The web addresses in plain text (src/markdown/bare-url-scan.ts) — a tool's output, a notice
 * line — found by the rule a reply's bare URLs follow (src/markdown/bare-url.ts).
 *
 * - Given a URL beside Chinese text or full-width punctuation, it ends where the Chinese begins,
 *   and a URL right after Chinese still starts.
 * - Given a sentence's trailing punctuation after a URL, it is left out; the same characters
 *   inside the URL stay in it.
 * - Given a `)` the URL opened, it stays in it; one it did not open ends it.
 * - Given `www.…`, it opens as `http://www.…`.
 * - Given things that are not web addresses — a word with `http://` inside it, another scheme,
 *   a bare `www.`, an email address (and a `www.` inside one), a path — nothing is linked.
 * - Given any of these lines, the addresses found are exactly the web links a reply renders for
 *   the same line.
 * - Given a long output, one pass finds every address.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { Md } from "../src/components/content/prose/prose";
import { findBareWebUrls } from "../src/markdown/bare-url-scan";
import { renderStatic } from "../src/testing";

/** Each address found, as `[the text it spans, its href]`. */
const found = (text: string) =>
  findBareWebUrls(text).map((url) => [text.slice(url.start, url.end), url.href]);

describe("web addresses in plain text", () => {
  it("ends a URL where Chinese or full-width punctuation begins, and starts one right after Chinese", () => {
    expect(found("服务已启动：http://localhost:7367/，打开看看")).toEqual([
      ["http://localhost:7367/", "http://localhost:7367/"],
    ]);
    expect(found("文档见https://penguin.ooo/docs/安装")).toEqual([
      ["https://penguin.ooo/docs/", "https://penguin.ooo/docs/"],
    ]);
    expect(found("https://a.example/x、https://b.example/y。")).toEqual([
      ["https://a.example/x", "https://a.example/x"],
      ["https://b.example/y", "https://b.example/y"],
    ]);
  });

  it("leaves a sentence's trailing punctuation out, and keeps the same characters inside", () => {
    expect(found("See https://example.com/docs.")).toEqual([
      ["https://example.com/docs", "https://example.com/docs"],
    ]);
    expect(found("Open https://example.com/a_b?q=*b, then wait!")).toEqual([
      ["https://example.com/a_b?q=*b", "https://example.com/a_b?q=*b"],
    ]);
    expect(found("'https://example.com/x';")).toEqual([
      ["https://example.com/x", "https://example.com/x"],
    ]);
  });

  it("keeps a ) the URL opened and ends at one it did not", () => {
    expect(found("https://en.wikipedia.org/wiki/Bash_(Unix_shell) is a shell")).toEqual([
      [
        "https://en.wikipedia.org/wiki/Bash_(Unix_shell)",
        "https://en.wikipedia.org/wiki/Bash_(Unix_shell)",
      ],
    ]);
    expect(found("(details at https://example.com/run/42)")).toEqual([
      ["https://example.com/run/42", "https://example.com/run/42"],
    ]);
  });

  it("opens www. as http://www.", () => {
    expect(found("mirror: www.example.com/pkg, or")).toEqual([
      ["www.example.com/pkg", "http://www.example.com/pkg"],
    ]);
  });

  it("links nothing that is not a web address", () => {
    for (const text of [
      "xhttp://example.com",
      "http:/example.com and https:example.com",
      "ftp://example.com/file",
      "the www. prefix",
      "mail someone@example.com",
      "mail user@www.example.com",
      "/home/user/www/index.html",
      "awww.example.com",
      "https://",
    ]) {
      expect(found(text), text).toEqual([]);
    }
  });

  it("finds exactly the web links a reply renders for the same line", () => {
    const webLinks = (text: string) =>
      [...renderStatic(createElement(Md, { text })).matchAll(/<a\b[^>]*href="([^"]*)"/g)]
        .map((m) => m[1]!)
        .filter((href) => /^https?:/i.test(href));
    for (const text of [
      "服务已启动：http://localhost:7367/，打开看看",
      "文档见https://penguin.ooo/docs/安装",
      "https://a.example/x、https://b.example/y。",
      "See https://example.com/docs.",
      "https://en.wikipedia.org/wiki/Bash_(Unix_shell) is a shell",
      "(details at https://example.com/run/42)",
      "mirror: www.example.com/pkg, or",
      "mail someone@example.com or user@www.example.com",
      "xhttp://example.com and ftp://example.com/file",
      "HTTPS://EXAMPLE.COM/UPPER?x=1#top",
    ]) {
      expect(
        findBareWebUrls(text).map((url) => url.href),
        text,
      ).toEqual(webLinks(text));
    }
  });

  it("finds every address of a long output in one pass", () => {
    const lines = Array.from({ length: 4000 }, (_, i) =>
      i % 40 === 0
        ? `step ${i}: uploaded to https://artifacts.example.com/build/${i}/log.txt，完成`
        : `step ${i}: compiling module_${i}.ts … ok (12 ms) [${"=".repeat(10)}]`,
    );
    const text = lines.join("\n");
    expect(text.length).toBeGreaterThan(100_000);
    const started = performance.now();
    const urls = findBareWebUrls(text);
    const took = performance.now() - started;
    expect(urls.map((url) => url.href)).toEqual(
      Array.from(
        { length: 100 },
        (_, n) => `https://artifacts.example.com/build/${n * 40}/log.txt`,
      ),
    );
    // A generous bound: one pass is milliseconds; a pass per character would be seconds.
    expect(took).toBeLessThan(1_000);
  });
});
