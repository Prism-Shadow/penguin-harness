/** What holds at every point of a stream, checked over every prefix of a corpus of replies. */
import { describe, expect, it } from "vitest";
import {
  createFallbackStream,
  createFloeParser,
  parseFloe,
  resolve,
  scopeOf,
  textOf,
  toFallbackMarkdown,
  type FloeDoc,
  type FloeNode,
} from "../src/index.js";
import { REPLIES } from "./corpus.js";

function byId(doc: FloeDoc): Map<string, FloeNode> {
  const found = new Map<string, FloeNode>();
  const visit = (nodes: readonly FloeNode[]) => {
    for (const node of nodes) {
      found.set(node.id, node);
      if (node.type === "element") visit(node.children);
    }
  };
  visit(doc.nodes);
  return found;
}

function written(node: FloeNode): string {
  if (node.type === "element") return node.name;
  return node.parts.map((part) => (typeof part === "string" ? part : `{${part.source}}`)).join("");
}

/** A small deterministic generator, so a failure repeats. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

describe.each(Object.entries(REPLIES))("while the %s reply streams", (_, reply) => {
  it("every prefix is a tree that resolves and prints without throwing", () => {
    for (let end = 0; end <= reply.length; end++) {
      for (const done of [false, true]) {
        const doc = parseFloe(reply.slice(0, end), { done });
        const scope = scopeOf(doc);
        for (const node of byId(doc).values()) {
          if (node.type === "text") textOf(node, scope);
          else resolve(node, scope);
        }
      }
      toFallbackMarkdown(reply.slice(0, end));
    }
  });

  it("the tree does not depend on how the text was cut", () => {
    const next = random(reply.length);
    const whole = parseFloe(reply);
    for (let round = 0; round < 30; round++) {
      const parser = createFloeParser();
      for (let at = 0; at < reply.length;) {
        const size = round === 0 ? 1 : 1 + Math.floor(next() * 12);
        const doc = parser.push(reply.slice(at, at + size));
        at += size;
        expect(doc).toEqual(parseFloe(reply.slice(0, at), { done: false }));
      }
      expect(parser.end()).toEqual(whole);
    }
  });

  it("a node keeps its place, text only grows, and a closed node never changes", () => {
    const parser = createFloeParser();
    let before = byId(parser.push(""));
    const steps = [...reply].map((char) => () => parser.push(char));
    for (const step of [...steps, () => parser.end()]) {
      const after = byId(step());
      for (const [id, node] of before) {
        const later = after.get(id);
        expect(later?.type).toBe(node.type);
        if (node.type === "element") expect(written(later!)).toBe(written(node));
        else expect(written(later!).startsWith(written(node))).toBe(true);
        if (!node.open) expect(later).toBe(node);
      }
      before = after;
    }
  });

  it("no half-read tag is ever shown as text", () => {
    const final = new Set(
      [...byId(parseFloe(reply)).values()].filter((n) => n.type === "text").map(written),
    );
    const parser = createFloeParser();
    for (const char of reply) {
      for (const node of byId(parser.push(char)).values()) {
        if (node.type !== "text") continue;
        expect([...final].some((text) => text.startsWith(written(node)))).toBe(true);
      }
    }
  });

  it("the fallback printed piece by piece says what the whole fallback says", () => {
    const stream = createFallbackStream({ lang: "en" });
    let out = "";
    for (const char of reply) out += stream.push(char);
    out += stream.end();
    expect(out.trim()).toBe(toFallbackMarkdown(reply, { lang: "en" }).trim());
  });
});

it("parsing time grows with the length of the reply, not with its square", () => {
  const block = `${REPLIES["budget"]}\n${REPLIES["chart"]}\n\n`;
  const time = (copies: number): number => {
    const text = block.repeat(copies);
    const started = performance.now();
    const parser = createFloeParser();
    for (let at = 0; at < text.length; at += 200) parser.push(text.slice(at, at + 200));
    parser.end();
    return performance.now() - started;
  };
  time(20);
  const small = Math.max(5, time(40));
  expect(time(320)).toBeLessThan(small * 8 * 4);
});
