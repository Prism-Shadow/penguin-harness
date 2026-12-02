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
  tabStopValue: string | null;
  onValueChange: (value: string) => void;
  getPanelId: (value: string) => string | undefined;
  getTriggerId: (value: string) => string;
  registerPanel: (value: string, id: string) => () => void;
  registerTrigger: (value: string, id: string, disabled: boolean) => () => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);

function domSlug(value: string): string {
  return value.replace(/[^a-zA-Z0-9-]/g, (ch) => `_${ch.codePointAt(0)?.toString(16) ?? "0"}_`);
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

export interface CompoundTabsProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  children?: ReactNode;
}

export type TabsProps<K extends string = string> = LegacyTabsProps<K> | CompoundTabsProps;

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
  disabled,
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
  const resolvedId = idProp ?? (ctx !== null ? tabDomId(ctx.baseId, value) : undefined);
  const registerTrigger = ctx?.registerTrigger;
  useLayoutEffect(() => {
    if (resolvedId === undefined || !registerTrigger) return;
    return registerTrigger(value, resolvedId, Boolean(disabled));
  }, [disabled, registerTrigger, resolvedId, value]);

  const resolvedAriaControls =
    ariaControlsProp ?? (ctx !== null ? ctx.getPanelId(value) : undefined);
  const resolvedAriaLabel =
    ariaLabelProp ?? (badge !== null && extracted !== "" ? `${extracted} · ${badge}` : undefined);
  const needsSrBadge = badge !== null && ariaLabelProp === undefined && extracted === "";
  const isTabStop = !disabled && (selected || ctx?.tabStopValue === value);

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
      tabIndex={tabIndexProp ?? (isTabStop ? 0 : -1)}
      disabled={disabled}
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
      {needsSrBadge && <span className="sr-only">{` · ${badge}`}</span>}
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
  /** Keep the panel mounted in the DOM even when inactive. */
  forceMount?: boolean;
  children?: ReactNode;
}

export function TabsContent<K extends string = string>({
  value,
  forceMount = false,
  children,
  className,
  id: idProp,
  tabIndex: tabIndexProp,
  "aria-labelledby": ariaLabelledByProp,
  ...rest
}: TabsContentProps<K>) {
  const ctx = useContext(TabsContext);
  const isActive = ctx === null || ctx.value === value;
  const isMounted = forceMount || isActive;
  const resolvedId = idProp ?? (ctx !== null ? panelDomId(ctx.baseId, value) : undefined);
  const registerPanel = ctx?.registerPanel;
  useLayoutEffect(() => {
    if (!isMounted || resolvedId === undefined || !registerPanel) return;
    return registerPanel(value, resolvedId);
  }, [isMounted, registerPanel, resolvedId, value]);

  if (!isMounted) return null;
  const resolvedAriaLabelledBy =
    ariaLabelledByProp ?? (ctx !== null ? ctx.getTriggerId(value) : undefined);

  return (
    <div
      role="tabpanel"
      {...(resolvedId !== undefined ? { id: resolvedId } : {})}
      {...(resolvedAriaLabelledBy !== undefined
        ? { "aria-labelledby": resolvedAriaLabelledBy }
        : {})}
      {...(forceMount && !isActive ? { hidden: true } : {})}
      tabIndex={tabIndexProp ?? 0}
      className={className}
      {...rest}
    >
      {children}
    </div>
  );
}

interface StaticTabsScan {
  triggerIds: Map<string, string>;
  enabledValues: string[];
  mountedPanelIds: Map<string, string>;
}

function collectStaticTabsTree(
  nodes: ReactNode,
  baseId: string,
  activeValue: string,
  out: StaticTabsScan,
): void {
  for (const child of Children.toArray(nodes)) {
    if (!isValidElement(child)) continue;
    if (child.type === Tabs) continue;
    if (child.type === TabsTrigger) {
      const tProps = (child as ReactElement<TabsTriggerProps>).props;
      if (typeof tProps.value === "string") {
        if (!out.triggerIds.has(tProps.value)) {
          out.triggerIds.set(tProps.value, tProps.id ?? tabDomId(baseId, tProps.value));
        }
        if (!tProps.disabled) {
          out.enabledValues.push(tProps.value);
        }
      }
      continue;
    }
    if (child.type === TabsContent) {
      const pProps = (child as ReactElement<TabsContentProps>).props;
      if (
        typeof pProps.value === "string" &&
        (Boolean(pProps.forceMount) || pProps.value === activeValue)
      ) {
        out.mountedPanelIds.set(pProps.value, pProps.id ?? panelDomId(baseId, pProps.value));
      }
      continue;
    }
    const nested = (child as ReactElement<{ children?: ReactNode }>).props.children;
    if (nested !== undefined) collectStaticTabsTree(nested, baseId, activeValue, out);
  }
}

interface RegisteredTrigger {
  token: symbol;
  value: string;
  id: string;
  disabled: boolean;
}

interface RegisteredPanel {
  token: symbol;
  value: string;
  id: string;
}

export function Tabs<K extends string = string>(props: LegacyTabsProps<K>): ReactElement;
export function Tabs(props: TabsProps<string>): ReactElement;
export function Tabs<K extends string = string>(props: TabsProps<K>): ReactElement {
  const baseId = useId();
  const isLegacy = "items" in props;
  const controlled = isLegacy ? props.active : props.value;
  const initial: string = isLegacy ? props.active : (props.defaultValue ?? "");
  const [uncontrolled, setUncontrolled] = useState<string>(initial);
  const [mountedPanels, setMountedPanels] = useState<readonly RegisteredPanel[]>([]);
  const [mountedTriggers, setMountedTriggers] = useState<readonly RegisteredTrigger[]>([]);
  const activeValue: string = isLegacy ? props.active : (controlled ?? uncontrolled);

  const staticScan = useMemo<StaticTabsScan>(() => {
    const out: StaticTabsScan = {
      triggerIds: new Map<string, string>(),
      enabledValues: [],
      mountedPanelIds: new Map<string, string>(),
    };
    if (isLegacy) {
      for (const item of props.items) {
        out.triggerIds.set(item.key, tabDomId(baseId, item.key));
        out.enabledValues.push(item.key);
      }
    } else if (props.children !== undefined) {
      collectStaticTabsTree(props.children, baseId, activeValue, out);
    }
    return out;
  }, [activeValue, baseId, isLegacy, isLegacy ? props.items : props.children]);

  const registerPanel = useCallback((val: string, id: string) => {
    const token = Symbol(val);
    setMountedPanels((prev) => [...prev, { token, value: val, id }]);
    return () => {
      setMountedPanels((prev) => prev.filter((entry) => entry.token !== token));
    };
  }, []);

  const registerTrigger = useCallback((val: string, id: string, disabled: boolean) => {
    const token = Symbol(val);
    setMountedTriggers((prev) => [...prev, { token, value: val, id, disabled }]);
    return () => {
      setMountedTriggers((prev) => prev.filter((entry) => entry.token !== token));
    };
  }, []);

  const dynamicPanelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of mountedPanels) {
      if (!map.has(entry.value)) map.set(entry.value, entry.id);
    }
    return map;
  }, [mountedPanels]);

  const dynamicTriggerMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of mountedTriggers) {
      if (!map.has(entry.value)) map.set(entry.value, entry.id);
    }
    return map;
  }, [mountedTriggers]);

  const getPanelId = useCallback(
    (val: string) => dynamicPanelMap.get(val) ?? staticScan.mountedPanelIds.get(val),
    [dynamicPanelMap, staticScan],
  );

  const getTriggerId = useCallback(
    (val: string) =>
      dynamicTriggerMap.get(val) ?? staticScan.triggerIds.get(val) ?? tabDomId(baseId, val),
    [baseId, dynamicTriggerMap, staticScan],
  );

  const tabStopValue = useMemo<string | null>(() => {
    const enabled =
      mountedTriggers.length > 0
        ? mountedTriggers.filter((t) => !t.disabled).map((t) => t.value)
        : staticScan.enabledValues;
    if (enabled.includes(activeValue)) return activeValue;
    return enabled[0] ?? null;
  }, [activeValue, mountedTriggers, staticScan]);

  const handleChange = useCallback(
    (next: string) => {
      if ("items" in props) {
        (props.onChange as (key: string) => void)(next);
      } else {
        if (props.value === undefined) setUncontrolled(next);
        props.onValueChange?.(next);
      }
    },
    [props],
  );

  const ctxValue = useMemo<TabsContextValue>(
    () => ({
      baseId,
      value: activeValue,
      tabStopValue,
      onValueChange: handleChange,
      getPanelId,
      getTriggerId,
      registerPanel,
      registerTrigger,
    }),
    [
      activeValue,
      baseId,
      getPanelId,
      getTriggerId,
      handleChange,
      registerPanel,
      registerTrigger,
      tabStopValue,
    ],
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
