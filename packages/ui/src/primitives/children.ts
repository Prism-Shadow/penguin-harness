import { Children, Fragment, cloneElement, isValidElement } from "react";
import type { ComponentType, ReactElement, ReactNode } from "react";

function isIterableNode(node: ReactNode): node is Iterable<ReactNode> {
  return (
    typeof node === "object" && node !== null && !isValidElement(node) && Symbol.iterator in node
  );
}

/**
 * Recursively flattens `React.Fragment` wrappers while preserving render order, scoping nested
 * array/iterable slots by their enclosing child position, and composing parent `Fragment` keys into
 * flattened elements (`${prefix}:${childKey}`), while preserving the original `child.key` of direct
 * keyed children so reordering keyed fragments, mapped groups, or slots retains component state.
 */
export function flattenChildren(children: ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  const walk = (node: ReactNode, prefix: string | null, index: number, isChildrenProp: boolean) => {
    if (node === null || node === undefined || typeof node === "boolean") return;
    if (isIterableNode(node)) {
      const iterPrefix = isChildrenProp
        ? prefix
        : prefix !== null
          ? `${prefix}/.${index}`
          : `.${index}`;
      let idx = 0;
      for (const item of node) {
        walk(item, iterPrefix, idx, false);
        idx += 1;
      }
      return;
    }
    if (isValidElement(node)) {
      if (node.type === Fragment) {
        const fragToken = node.key !== null ? `$${String(node.key)}` : `.${index}`;
        const nextPrefix = prefix !== null ? `${prefix}/${fragToken}` : fragToken;
        walk((node as ReactElement<{ children?: ReactNode }>).props.children, nextPrefix, 0, true);
        return;
      }
      if (prefix !== null) {
        const ownToken = node.key !== null ? `$${String(node.key)}` : `.${index}`;
        out.push(cloneElement(node, { key: `${prefix}:${ownToken}` }));
        return;
      }
      out.push(node.key !== null ? node : cloneElement(node, { key: `.${index}` }));
      return;
    }
    out.push(node);
  };
  walk(children, null, 0, true);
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
