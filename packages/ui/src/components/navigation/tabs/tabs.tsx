/**
 * The tab switcher: an underline tab bar that scrolls sideways on a narrow screen.
 *
 * The selected tab's marker is the theme's to draw: the bar carries the `ui-underline-nav` hook,
 * and the recipes select the tabs by `role="tab"` and `aria-selected`; in Primer the marker is the
 * tab's own bottom border.
 *
 * A tab may carry an update badge: a sentence saying what is updatable behind it. The dot itself
 * says nothing; the sentence is folded into the tab's tooltip and accessible name.
 */
import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  KeyboardEvent as ReactKeyboardEvent,
  ReactElement,
  ReactNode,
} from "react";
import { extractText } from "../../../primitives/children";
import { cn } from "../../../primitives/cn";
import { UpdateDot } from "../../icons/update-dot/update-dot";

export interface TabItem<K extends string = string> {
  key: K;
  label: string;
  /**
   * Something updatable behind this tab: raises an update badge and folds this sentence into
   * the tab's tooltip and accessible name. Null or omitted: no badge.
   */
  badge?: string | null;
}

interface TabsContextValue {
  baseId: string;
  value: string;
  onValueChange: (value: string) => void;
  hasPanel: (value: string) => boolean;
  registerPanel: (value: string) => () => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);

function domSlug(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, (ch) => `_${ch.codePointAt(0)?.toString(16) ?? "0"}_`);
}

function tabDomId(baseId: string, value: string): string {
  return `${baseId}-tab-${domSlug(value)}`;
}

function panelDomId(baseId: string, value: string): string {
  return `${baseId}-panel-${domSlug(value)}`;
}

export interface LegacyTabsProps<K extends string = string> {
  items: ReadonlyArray<TabItem<K>>;
  active: K;
  onChange: (key: K) => void;
}

export interface CompoundTabsProps<K extends string = string> {
  value?: K;
  defaultValue?: K;
  onValueChange?: (key: K) => void;
  className?: string;
  children?: ReactNode;
}

export type TabsProps<K extends string = string> = LegacyTabsProps<K> | CompoundTabsProps<K>;

export function TabsList({
  children,
  className = "",
  onKeyDown,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    const triggers = [
      ...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'),
    ];
    if (triggers.length === 0) return;
    const activeEl = document.activeElement;
    const currentIdx = triggers.findIndex((el) => el === activeEl || el.contains(activeEl));
    if (currentIdx < 0 && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    let nextIdx = 0;
    if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = triggers.length - 1;
    } else if (e.key === "ArrowRight") {
      nextIdx = (currentIdx + 1) % triggers.length;
    } else {
      nextIdx = (currentIdx - 1 + triggers.length) % triggers.length;
    }
    const target = triggers[nextIdx];
    if (target) {
      target.focus();
      target.click();
    }
  };

  const baseClass =
    "ui-underline-nav flex max-w-full gap-1 overflow-x-auto overflow-y-hidden border-b border-line";
  return (
    <div
      role="tablist"
      onKeyDown={handleKeyDown}
      // overflow-y-hidden: only the horizontal axis scrolls; with overflow-x-auto alone some
      // browsers reserve a vertical scrollbar gutter.
      className={className ? cn(baseClass, className) : baseClass}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface TabsTriggerProps<K extends string = string> extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "value"
> {
  value: K;
  /** Optional update sentence raising an inline `UpdateDot` and accessible hint. */
  badge?: string | null;
  children?: ReactNode;
}

export function TabsTrigger<K extends string = string>({
  value,
  badge: rawBadge,
  className = "",
  onClick,
  id: idProp,
  tabIndex: tabIndexProp,
  "aria-controls": ariaControlsProp,
  "aria-label": ariaLabelProp,
  children,
  ...rest
}: TabsTriggerProps<K>) {
  const ctx = useContext(TabsContext);
  const selected = ctx?.value === value;
  const badge = rawBadge ?? null;
  const extracted = extractText(children).trim();
  const labelText = extracted !== "" ? extracted : value;
  const resolvedId = idProp ?? (ctx !== null ? tabDomId(ctx.baseId, value) : undefined);
  const resolvedAriaControls =
    ariaControlsProp ??
    (ctx !== null && ctx.hasPanel(value) ? panelDomId(ctx.baseId, value) : undefined);
  const resolvedAriaLabel =
    ariaLabelProp ?? (badge !== null ? `${labelText} · ${badge}` : undefined);

  const baseClass = `relative -mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors duration-150 ${
    selected
      ? "border-fg font-semibold text-fg"
      : "border-transparent text-fg-muted hover:border-line-emphasis hover:text-fg"
  }`;

  return (
    <button
      type="button"
      role="tab"
      {...(resolvedId !== undefined ? { id: resolvedId } : {})}
      aria-selected={selected}
      {...(resolvedAriaControls !== undefined ? { "aria-controls": resolvedAriaControls } : {})}
      tabIndex={tabIndexProp ?? (selected ? 0 : -1)}
      {...(badge !== null ? { "data-tooltip": badge } : {})}
      {...(resolvedAriaLabel !== undefined ? { "aria-label": resolvedAriaLabel } : {})}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) {
          ctx?.onValueChange(value);
        }
      }}
      className={className ? cn(baseClass, className) : baseClass}
      {...rest}
    >
      {children}
      {/* Inside the button's own padding, not hanging off its corner: the bar clips
          vertically (overflow-y-hidden above), so an overhanging dot would be cut. */}
      {badge !== null && <UpdateDot size="inline" position="right-1 top-1" />}
    </button>
  );
}

export interface TabsContentProps<
  K extends string = string,
> extends HTMLAttributes<HTMLDivElement> {
  value: K;
  children?: ReactNode;
}

export function TabsContent<K extends string = string>({
  value,
  children,
  className,
  id: idProp,
  tabIndex: tabIndexProp,
  "aria-labelledby": ariaLabelledByProp,
  ...rest
}: TabsContentProps<K>) {
  const ctx = useContext(TabsContext);
  const registerPanel = ctx?.registerPanel;
  useLayoutEffect(() => registerPanel?.(value), [registerPanel, value]);

  if (ctx !== null && ctx.value !== value) return null;
  const resolvedId = idProp ?? (ctx !== null ? panelDomId(ctx.baseId, value) : undefined);
  const resolvedAriaLabelledBy =
    ariaLabelledByProp ?? (ctx !== null ? tabDomId(ctx.baseId, value) : undefined);

  return (
    <div
      role="tabpanel"
      {...(resolvedId !== undefined ? { id: resolvedId } : {})}
      {...(resolvedAriaLabelledBy !== undefined
        ? { "aria-labelledby": resolvedAriaLabelledBy }
        : {})}
      tabIndex={tabIndexProp ?? 0}
      className={className}
      {...rest}
    >
      {children}
    </div>
  );
}

function collectStaticPanelValues(nodes: ReactNode, out: Set<string>): void {
  for (const child of Children.toArray(nodes)) {
    if (!isValidElement(child)) continue;
    if (child.type === TabsContent) {
      const val = (child as ReactElement<TabsContentProps>).props.value;
      if (typeof val === "string") out.add(val);
    }
    const nested = (child as ReactElement<{ children?: ReactNode }>).props.children;
    if (nested !== undefined) collectStaticPanelValues(nested, out);
  }
}

export function Tabs<K extends string = string>(props: TabsProps<K>) {
  const baseId = useId();
  const isLegacy = "items" in props;
  const controlled = isLegacy ? props.active : props.value;
  const initial: string = isLegacy ? props.active : (props.defaultValue ?? "");
  const [uncontrolled, setUncontrolled] = useState<string>(initial);
  const [panelCounts, setPanelCounts] = useState<Readonly<Record<string, number>>>({});
  const current = controlled ?? uncontrolled;

  const staticPanels = useMemo(() => {
    const found = new Set<string>();
    if (!isLegacy && props.children !== undefined) {
      collectStaticPanelValues(props.children, found);
    }
    return found;
  }, [isLegacy, isLegacy ? undefined : props.children]);

  const registerPanel = useCallback((val: string) => {
    setPanelCounts((prev) => ({ ...prev, [val]: (prev[val] ?? 0) + 1 }));
    return () => {
      setPanelCounts((prev) => {
        const nextCount = (prev[val] ?? 1) - 1;
        if (nextCount <= 0) {
          const { [val]: _, ...rest } = prev;
          return rest;
        }
        return { ...prev, [val]: nextCount };
      });
    };
  }, []);

  const hasPanel = useCallback(
    (val: string) => staticPanels.has(val) || (panelCounts[val] ?? 0) > 0,
    [staticPanels, panelCounts],
  );

  const handleChange = useCallback(
    (next: string) => {
      if ("items" in props) {
        (props.onChange as (key: string) => void)(next);
      } else {
        if (props.value === undefined) setUncontrolled(next);
        (props.onValueChange as ((key: string) => void) | undefined)?.(next);
      }
    },
    [props],
  );

  const ctxValue = useMemo<TabsContextValue>(
    () => ({
      baseId,
      value: isLegacy ? props.active : current,
      onValueChange: handleChange,
      hasPanel,
      registerPanel,
    }),
    [baseId, isLegacy, isLegacy ? props.active : current, handleChange, hasPanel, registerPanel],
  );

  if (isLegacy) {
    return (
      <TabsContext.Provider value={ctxValue}>
        <TabsList>
          {props.items.map((item) => (
            <TabsTrigger key={item.key} value={item.key} badge={item.badge}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </TabsContext.Provider>
    );
  }

  return (
    <TabsContext.Provider value={ctxValue}>
      {props.className !== undefined ? (
        <div className={props.className}>{props.children}</div>
      ) : (
        props.children
      )}
    </TabsContext.Provider>
  );
}
