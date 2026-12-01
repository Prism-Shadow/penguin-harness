/**
 * The tab switcher (controlled): an underline tab bar that scrolls sideways on a narrow screen.
 *
 * The selected tab's marker is the theme's to draw: the bar carries the `ui-underline-nav` hook,
 * and the recipes select the tabs by `role="tab"` and `aria-selected`; in Primer the marker is the
 * tab's own bottom border.
 *
 * A tab may carry an update badge: a sentence saying what is updatable behind it. The dot itself
 * says nothing; the sentence is folded into the tab's tooltip and accessible name.
 */
import { createContext, useCallback, useContext, useState } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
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
  value: string;
  onValueChange: (value: string) => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);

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

export function TabsList({ children, className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="tablist"
      // overflow-y-hidden: only the horizontal axis scrolls; with overflow-x-auto alone some
      // browsers reserve a vertical scrollbar gutter.
      className={`ui-underline-nav flex max-w-full gap-1 overflow-x-auto overflow-y-hidden border-b border-line${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface TabsTriggerProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  value: string;
  /** Optional update sentence raising an inline `UpdateDot` and accessible hint. */
  badge?: string | null;
  children?: ReactNode;
}

export function TabsTrigger({
  value,
  badge: rawBadge,
  className = "",
  onClick,
  children,
  ...rest
}: TabsTriggerProps) {
  const ctx = useContext(TabsContext);
  const selected = ctx?.value === value;
  const badge = rawBadge ?? null;
  const labelText = typeof children === "string" ? children : value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      {...(badge !== null
        ? { "data-tooltip": badge, "aria-label": `${labelText} · ${badge}` }
        : {})}
      onClick={(e) => {
        ctx?.onValueChange(value);
        onClick?.(e);
      }}
      className={`relative -mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors duration-150 ${
        selected
          ? "border-fg font-semibold text-fg"
          : "border-transparent text-fg-muted hover:border-line-emphasis hover:text-fg"
      }${className ? ` ${className}` : ""}`}
      {...rest}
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
  children?: ReactNode;
}

export function TabsContent({ value, children, className, ...rest }: TabsContentProps) {
  const ctx = useContext(TabsContext);
  if (ctx !== null && ctx.value !== value) return null;
  return (
    <div role="tabpanel" className={className} {...rest}>
      {children}
    </div>
  );
}

export function Tabs<K extends string = string>(props: TabsProps<K>) {
  const isLegacy = "items" in props;
  const controlled = isLegacy ? props.active : props.value;
  const initial = isLegacy ? props.active : (props.defaultValue ?? ("" as K));
  const [uncontrolled, setUncontrolled] = useState<string>(initial);
  const current = controlled ?? uncontrolled;

  const handleChange = useCallback(
    (next: string) => {
      if (isLegacy) {
        props.onChange(next as K);
      } else {
        if (props.value === undefined) setUncontrolled(next);
        props.onValueChange?.(next as K);
      }
    },
    [isLegacy, props],
  );

  if (isLegacy) {
    return (
      <TabsContext.Provider value={{ value: props.active, onValueChange: handleChange }}>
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
    <TabsContext.Provider value={{ value: current, onValueChange: handleChange }}>
      {props.className !== undefined ? (
        <div className={props.className}>{props.children}</div>
      ) : (
        props.children
      )}
    </TabsContext.Provider>
  );
}
