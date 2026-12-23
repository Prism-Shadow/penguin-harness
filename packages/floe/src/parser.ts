/**
 * The parser: any prefix of a reply gives a valid tree.
 *
 * It keeps one committed state and reads forward from it. Everything whose meaning can no longer
 * change is committed; what is left over at the end of the text (half a tag, half an attribute, an
 * open code fence line) is read onto a copy, shown as far as it is certain, and read again with
 * the next update. So each update costs what the new text costs, not what the reply costs, and a
 * committed node is one object for the rest of the stream.
 */
import { factsOf } from "./facts.js";
import { element, markdown, Reader, START, type State } from "./reader.js";
import type { FloeDoc, FloeNode } from "./types.js";

export interface FloeParser {
  /** The reply so far. Cheap when it only grew since the last call. */
  update(text: string): FloeDoc;
  /** The reply is complete: what is still open is closed, and reported. */
  finish(): FloeDoc;
}

export function createFloeParser(): FloeParser {
  let source = "";
  let state: State = { ...START };
  let doc: FloeDoc | null = null;

  const show = (done: boolean): FloeDoc => {
    doc = snapshot(state, source, done, doc);
    return doc;
  };

  return {
    update(text) {
      const grew = continues(text, source);
      const next = text.includes("\r", grew ? source.length : 0)
        ? text.replace(/\r\n?/g, "\n")
        : text;
      if (doc !== null && !doc.done && next === source) return doc;
      if (doc?.done || !(grew || continues(next, source))) {
        state = { ...START };
        if (doc?.done) doc = null;
      }
      source = next;
      const reader = new Reader(state, source, false);
      reader.run();
      state = reader.state;
      return show(false);
    },
    finish() {
      return doc?.done ? doc : show(true);
    },
  };
}

/** `startsWith`, many times faster on a long reply: engines compare two whole texts at once. */
const continues = (text: string, start: string): boolean => text.slice(0, start.length) === start;

/** Parses a whole reply at once, or a prefix of one with `done: false`. */
export function parseFloe(text: string, options: { done?: boolean } = {}): FloeDoc {
  const parser = createFloeParser();
  const doc = parser.update(text);
  return options.done === false ? doc : parser.finish();
}

/** The tree for a state: the open nodes built, each one kept from the last tree when it is equal. */
function snapshot(committed: State, source: string, done: boolean, last: FloeDoc | null): FloeDoc {
  const reader = new Reader({ ...committed }, source, done);
  if (done) {
    reader.run();
    reader.closeAll();
  } else {
    reader.showTail();
  }
  const { state } = reader;
  let nodes = state.root;
  // From the innermost open element outwards: each one is the last child of the one around it.
  let inner: FloeNode | null = state.tag !== null ? element(state.tag, [], false, true) : null;
  const text = state.text !== null ? markdown(state.text, !done && state.tag === null) : null;
  for (let i = state.stack.length; i >= 0; i--) {
    const siblings = i === 0 ? state.root : state.stack[i - 1]!.children;
    const own = [
      ...siblings,
      ...(i === state.stack.length && text !== null ? [text] : []),
      ...(inner !== null ? [inner] : []),
    ];
    if (i === 0) nodes = own;
    else inner = element(state.stack[i - 1]!, own, true, true);
  }
  nodes = reuse(nodes, last?.nodes ?? []);
  const facts = factsOf(state.root, nodes.slice(state.root.length));
  const issues =
    state.issues.length === 0
      ? facts.issues
      : [...facts.issues, ...state.issues].sort((a, b) => a.line - b.line);
  if (
    last !== null &&
    last.done === done &&
    last.nodes === nodes &&
    last.issues.length === issues.length
  ) {
    return last;
  }
  return { nodes, state: facts.state, done, issues };
}

function reuse(nodes: readonly FloeNode[], last: readonly FloeNode[]): readonly FloeNode[] {
  let same = nodes.length === last.length;
  const out = nodes.map((node, i) => {
    const kept = last[i] === undefined ? node : reuseNode(node, last[i]);
    if (kept !== last[i]) same = false;
    return kept;
  });
  return same ? last : out;
}

function reuseNode(node: FloeNode, last: FloeNode): FloeNode {
  if (node === last) return last;
  if (node.kind !== last.kind || node.id !== last.id || node.open !== last.open) return node;
  if (node.kind === "markdown") {
    return last.kind === "markdown" &&
      node.parts.length === last.parts.length &&
      node.parts.every((part, i) => part === last.parts[i])
      ? last
      : node;
  }
  if (last.kind !== "element" || node.name !== last.name) return node;
  const children = reuse(node.children, last.children);
  const names = Object.keys(node.attrs);
  const equal =
    children === last.children &&
    node.tagDone === last.tagDone &&
    node.issues.length === last.issues.length &&
    names.length === Object.keys(last.attrs).length &&
    names.every((name) => node.attrs[name] === last.attrs[name]);
  return equal ? last : { ...node, children };
}
