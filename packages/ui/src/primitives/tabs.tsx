/**
 * Compound tabs for `@prismshadow/penguin-ui/primitives`: `Tabs` (controlled with `value` and
 * `onValueChange`, or uncontrolled with `defaultValue`), `TabsList`, `TabsTrigger`, `TabsContent`.
 *
 * The bar and its tabs carry the same classes and hook (`ui-underline-nav`, `role="tab"`,
 * `aria-selected`) as the root entry's `Tabs`, so every theme draws them alike; on top, each tab
 * names its panel (`aria-controls` / `aria-labelledby`) and the arrow keys, Home and End move
 * between tabs. Given `items`, this `Tabs` renders the root entry's prop-based `Tabs`, which is
 * unchanged.
 */
import { createContext, useContext, useId, useState } from "react";
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from "react";
import { UpdateDot } from "../components/icons/update-dot/update-dot";
import { Tabs as ItemTabs } from "../components/navigation/tabs/tabs";
import type { TabItem } from "../components/navigation/tabs/tabs";
import { extractText } from "./children";
import { cn } from "./cn";

export type { TabItem };

interface TabsContextValue {
  value: string;
  select: (value: string) => void;
  tabId: (value: string) => string;
  panelId: (value: string) => string;
}

const TabsContext = createContext<TabsContextValue | null>(null);

/** An id-safe spelling of a tab's value, so any string can be a value. */
const slug = (value: string) =>
  value.replace(/[^a-zA-Z0-9-]/g, (ch) => `_${ch.codePointAt(0)?.toString(16) ?? "0"}_`);

export interface ItemTabsProps<K extends string = string> {
  items: ReadonlyArray<TabItem<K>>;
  active: K;
  onChange: (key: K) => void;
}

export interface CompoundTabsProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  children?: ReactNode;
}

export type TabsProps<K extends string = string> = ItemTabsProps<K> | CompoundTabsProps;

export function Tabs<K extends string = string>(props: TabsProps<K>) {
  if ("items" in props) return <ItemTabs {...props} />;
  return <CompoundTabs {...props} />;
}

function CompoundTabs({
  value,
  defaultValue,
  onValueChange,
  className,
  children,
}: CompoundTabsProps) {
  const baseId = useId();
  const [own, setOwn] = useState(defaultValue ?? "");
  const ctx: TabsContextValue = {
    value: value ?? own,
    select: (next) => {
      if (value === undefined) setOwn(next);
      onValueChange?.(next);
    },
    tabId: (v) => `${baseId}-tab-${slug(v)}`,
    panelId: (v) => `${baseId}-panel-${slug(v)}`,
  };
  return (
    <TabsContext.Provider value={ctx}>
      {className !== undefined ? <div className={className}>{children}</div> : children}
    </TabsContext.Provider>
  );
}

const MOVES: Readonly<Record<string, (index: number, count: number) => number>> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_i, n) => n - 1,
};

export function TabsList({
  children,
  className,
  onKeyDown,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  const list =
    "ui-underline-nav flex max-w-full gap-1 overflow-x-auto overflow-y-hidden border-b border-line";
  const onListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    const move = MOVES[e.key];
    if (e.defaultPrevented || move === undefined) return;
    const tabs = [
      ...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'),
    ];
    const current = tabs.findIndex((tab) => tab.contains(document.activeElement));
    if (tabs.length === 0 || (current < 0 && e.key.startsWith("Arrow"))) return;
    e.preventDefault();
    const target = tabs[move(current, tabs.length)];
    target?.focus();
    target?.click();
  };
  return (
    <div
      role="tablist"
      // overflow-y-hidden: only the horizontal axis scrolls; with overflow-x-auto alone some
      // browsers reserve a vertical scrollbar gutter.
      {...rest}
      onKeyDown={onListKeyDown}
      className={className ? cn(list, className) : list}
    >
      {children}
    </div>
  );
}

export interface TabsTriggerProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  value: string;
  /** Something updatable behind this tab: an update dot, and the sentence in its tooltip and name. */
  badge?: string | null;
}

export function TabsTrigger({
  value,
  badge = null,
  className,
  onClick,
  children,
  ...rest
}: TabsTriggerProps) {
  const ctx = useContext(TabsContext);
  const selected = ctx?.value === value;
  const text = extractText(children).trim();
  const look = `relative -mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors duration-150 ${
    selected
      ? "border-fg font-semibold text-fg"
      : "border-transparent text-fg-muted hover:border-line-emphasis hover:text-fg"
  }`;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      {...(ctx !== null ? { id: ctx.tabId(value), "aria-controls": ctx.panelId(value) } : {})}
      {...(badge !== null ? { "data-tooltip": badge, "aria-label": `${text} · ${badge}` } : {})}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) ctx?.select(value);
      }}
      className={className ? cn(look, className) : look}
    >
      {children}
      {/* Inside the button's own padding, not hanging off its corner: the bar clips
          vertically (overflow-y-hidden above), so an overhanging dot would be cut. */}
      {badge !== null && <UpdateDot size="inline" position="right-1 top-1" />}
    </button>
  );
}

export interface TabsContentProps extends HTMLAttributes<HTMLDivElement> {
  value: string;
  /** Keep the panel mounted (hidden) while its tab is not selected. */
  forceMount?: boolean;
}

/** The selected tab's panel; the others are not rendered unless `forceMount`. */
export function TabsContent({ value, forceMount = false, children, ...rest }: TabsContentProps) {
  const ctx = useContext(TabsContext);
  const active = ctx === null || ctx.value === value;
  if (!active && !forceMount) return null;
  return (
    <div
      role="tabpanel"
      tabIndex={0}
      {...(ctx !== null ? { id: ctx.panelId(value), "aria-labelledby": ctx.tabId(value) } : {})}
      {...(active ? {} : { hidden: true })}
      {...rest}
    >
      {children}
    </div>
  );
}
