import { Children, Fragment, cloneElement, isValidElement } from "react";
import type { ComponentType, ReactElement, ReactNode } from "react";

function isIterableNode(node: ReactNode): node is Iterable<ReactNode> {
  return (
    typeof node === "object" && node !== null && !isValidElement(node) && Symbol.iterator in node
  );
}

function escapeKeySegment(raw: string): string {
  return raw.replace(/%/g, "%25").replace(/\//g, "%2F");
}

/**
 * Recursively flattens `React.Fragment` wrappers while preserving render order and assigning each
 * output element a collision-free structural tree-path key (`a<slot>/`, `fk:<key>/`, `fi:<idx>/`,
 * `ek:<key>`, `ei:<idx>`). Because `/` is escaped inside user keys and every path segment carries
 * its kind tag, nested array keys (`a0/ek:a`) can never collide with direct sibling keys (including
 * keys pre-formatted by `React.Children.toArray` such as `ek:.0:$a`).
 */
export function flattenChildren(children: ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  const walk = (node: ReactNode, path: string, index: number, isChildrenProp: boolean) => {
    if (node === null || node === undefined || typeof node === "boolean") return;
    if (isIterableNode(node)) {
      const iterPath = isChildrenProp ? path : `${path}a${index}/`;
      let idx = 0;
      for (const item of node) {
        walk(item, iterPath, idx, false);
        idx += 1;
      }
      return;
    }
    if (isValidElement(node)) {
      if (node.type === Fragment) {
        const fragSeg =
          node.key !== null ? `fk:${escapeKeySegment(String(node.key))}/` : `fi:${index}/`;
        walk(
          (node as ReactElement<{ children?: ReactNode }>).props.children,
          `${path}${fragSeg}`,
          0,
          true,
        );
        return;
      }
      const leafSeg =
        node.key !== null ? `ek:${escapeKeySegment(String(node.key))}` : `ei:${index}`;
      out.push(cloneElement(node, { key: `${path}${leafSeg}` }));
      return;
    }
    out.push(node);
  };
  walk(children, "", 0, true);
  return out;
}

/** Boundary component types (`Dialog`, `DialogContent`, `AlertDialog`, `AlertDialogContent`) where scoped child walks stop. */
export const dialogBoundaryTypes = new WeakSet<object>();

/**
 * Searches a static JSX child tree for the first element of `targetType`, stopping before any
 * nested boundary component in `stopTypes` (such as a nested `<Dialog>` or `<AlertDialog>`).
 */
export function findScopedElement<P = Record<string, unknown>>(
  children: ReactNode,
  targetType: ComponentType<never> | ((props: never) => ReactNode),
  stopTypes?: WeakSet<object>,
): ReactElement<P> | null {
  for (const child of Children.toArray(children)) {
    if (!isValidElement(child)) continue;
    if (child.type === targetType) return child as ReactElement<P>;
    if (
      stopTypes !== undefined &&
      (typeof child.type === "function" || typeof child.type === "object") &&
      child.type !== null &&
      stopTypes.has(child.type)
    ) {
      continue;
    }
    const nested = (child as ReactElement<{ children?: ReactNode }>).props.children;
    if (nested !== undefined) {
      const hit = findScopedElement<P>(nested, targetType, stopTypes);
      if (hit !== null) return hit;
    }
  }
  return null;
}

/** Checks whether a static JSX child tree contains an element of `targetType` before effects run. */
export function hasDescendantElement(
  children: ReactNode,
  targetType: ComponentType<never> | ((props: never) => ReactNode),
  stopTypes?: WeakSet<object>,
): boolean {
  return findScopedElement(children, targetType, stopTypes) !== null;
}

/** Extracts plain human-readable text from a ReactNode tree for accessible names. */
export function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement(node)) {
    return extractText((node as ReactElement<{ children?: ReactNode }>).props.children);
  }
  return "";
}
