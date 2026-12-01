import { Children, Fragment, isValidElement } from "react";
import type { ComponentType, ReactElement, ReactNode } from "react";

/**
 * Recursively flattens `React.Fragment` wrappers while preserving render order so compound slots
 * (`DropdownMenuTrigger`, `DropdownMenuContent`, `CardAction`, `AlertTitle`, `AlertDescription`,
 * `DialogTitle`, `DialogDescription`, `TableRow`) work identically when conditionally grouped in
 * `<>...</>`.
 */
export function flattenChildren(children: ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  const push = (nodes: ReactNode) => {
    for (const child of Children.toArray(nodes)) {
      if (isValidElement(child) && child.type === Fragment) {
        push((child as ReactElement<{ children?: ReactNode }>).props.children);
      } else {
        out.push(child);
      }
    }
  };
  push(children);
  return out;
}

/** Checks whether a static JSX child tree contains an element of `targetType` before effects run. */
export function hasDescendantElement(
  children: ReactNode,
  targetType: ComponentType<never> | ((props: never) => ReactNode),
): boolean {
  for (const child of Children.toArray(children)) {
    if (!isValidElement(child)) continue;
    if (child.type === targetType) return true;
    const nested = (child as ReactElement<{ children?: ReactNode }>).props.children;
    if (nested !== undefined && hasDescendantElement(nested, targetType)) return true;
  }
  return false;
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
