import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentType,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ChatSessionContext } from "./chat-session";
import { PageIdentity } from "./page-focus";
import type { OpenPage, PageLayout } from "./page-layout";

/** Undefined is an ordinary page. A Session workbench with no target opens its Session directory. */
export function sessionToolTarget(path: string): string | null | undefined {
  const url = new URL(path, "http://localhost");
  return /^\/session-tools\/[^/]+\/?$/.test(url.pathname)
    ? url.searchParams.get("session") || null
    : undefined;
}

export function sessionAppPair(layout: PageLayout) {
  if (layout.visible.length !== 2) return null;
  const [a, b] = layout.visible.map((id) => layout.pages.find((page) => page.id === id));
  const session = a?.kind === "session" ? a : b?.kind === "session" ? b : null;
  const app = session === a ? b : a;
  return session &&
    app &&
    ((app.catalogDock && app.kind === "catalog") ||
      ((app.catalogDock || sessionToolTarget(app.path) !== null) &&
        (app.kind === "window" || app.kind === "system" || app.kind === "workbenches")))
    ? { session, app }
    : null;
}

/** Docked pages live in this browser window. A panel ID can never start with a colon. */
export const dockPageKey = (id: string) => ":" + id;
export const dockPageId = (key: string) => (key.startsWith(":") ? key.slice(1) : null);

interface ContextualPage {
  resolve(path: string): OpenPage | null;
  existingPanelId?(page: OpenPage): string | null;
  Body: ComponentType<{ page: OpenPage; sessionId: string; active: boolean }>;
}
let contextual: ContextualPage | undefined;
/** A Session tool can draw its own workbench using the surrounding Chat controller. */
export function registerSessionAppDockAdapter(adapter: ContextualPage) {
  contextual = adapter;
  return () => {
    if (contextual === adapter) contextual = undefined;
  };
}
export function existingDockPanel(page: OpenPage) {
  return page.resourceHost ? null : (contextual?.existingPanelId?.(page) ?? null);
}
export function contextualDockPage(path: string) {
  return contextual?.resolve(path) ?? null;
}

/** An archived Chat stays a stub. Only its explicitly addressed workbench receives the Session. */
export function ScopedPanelSession({ path, children }: { path?: string; children: ReactNode }) {
  const chat = useContext(ChatSessionContext);
  const host = useContext(PageIdentity)?.sessionHost;
  const value = useMemo(() => {
    if (
      !chat ||
      chat.selected ||
      !host?.session.archived ||
      !path ||
      sessionToolTarget(path) !== host.session.sessionId ||
      chat.projectId !== host.session.projectId
    )
      return chat;
    const query = new URL(path, "http://localhost").searchParams;
    return query.get("project") === host.session.projectId &&
      (query.get("machine") || null) === host.machineId
      ? { ...chat, selected: host.session }
      : chat;
  }, [chat, host, path]);
  return <ChatSessionContext.Provider value={value}>{children}</ChatSessionContext.Provider>;
}

interface DockBounds {
  left: number;
  top: number;
  width: number;
  height: number;
  /** The app stands on the edge the dock is resized by, and covers the inside of its handle. */
  onEdge: boolean;
}
const bounds = new Map<string, DockBounds>();
/**
 * The docks an app is anchored in, by their `measure`. There are two while one conversation gives
 * way to another with the same app beside it; the newest places the app, and when it goes, the
 * one still there does.
 */
const anchors = new Map<string, Array<() => void>>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function changed() {
  for (const notify of listeners) notify();
}
export function useDockBounds(id: string) {
  return useSyncExternalStore(
    subscribe,
    () => bounds.get(id) ?? null,
    () => null,
  );
}
export const slotDomId = (id: string) => "workspace-page-" + encodeURIComponent(id);

/**
 * The inside of the dock's resize handle, over an app laid on the dock: the handle is in the Chat
 * window, a layer of its own under the app's. What the pointer does here is the handle's.
 */
export function DockAppEdge({ id }: { id: string }) {
  const handle = () =>
    document
      .querySelector(`[aria-owns="${CSS.escape(slotDomId(id))}"]`)
      ?.closest('[data-slot="dock"]')
      ?.querySelector('[data-slot="dock-resize-handle"]');
  const pass = ({ nativeEvent }: MouseEvent) => {
    const Kind = nativeEvent.constructor as typeof globalThis.MouseEvent;
    if (handle()?.dispatchEvent(new Kind(nativeEvent.type, nativeEvent)) === false)
      nativeEvent.preventDefault();
  };
  const lit = useRef<Element>(null);
  const hover = (on: boolean) => () => {
    lit.current = handle() ?? null;
    lit.current?.toggleAttribute("data-hover", on);
  };
  // Closed under a resting pointer, the app takes the line's light with it.
  useEffect(() => () => lit.current?.removeAttribute("data-hover"), []);
  return (
    <div
      aria-hidden
      data-dock-edge
      className="absolute inset-y-0 start-0 z-handle w-1.5 cursor-col-resize touch-none"
      onPointerDown={pass}
      onDoubleClick={pass}
      onPointerEnter={hover(true)}
      onPointerLeave={hover(false)}
    />
  );
}

function DockAppAnchor({ id, active }: { id: string; active: boolean }) {
  const anchor = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = anchor.current;
    const host = element?.closest<HTMLElement>("[data-page-viewport]");
    const content = element?.closest<HTMLElement>("[data-dock-content]");
    const dock = element?.closest<HTMLElement>('[data-slot="dock"]');
    if (!element || !host || !active) return;
    const docks = anchors.get(id) ?? [];
    anchors.set(id, docks);
    docks.push(measure);
    function measure() {
      if (docks.at(-1) !== measure) return;
      const rect = element!.getBoundingClientRect();
      const frame = content?.getBoundingClientRect();
      if (frame && (frame.width < 1 || frame.height < 1)) {
        if (bounds.delete(id)) changed();
        return;
      }
      if (
        frame &&
        !bounds.has(id) &&
        (frame.width < rect.width - 2 || frame.height < rect.height - 2)
      )
        return;
      const root = host!.getBoundingClientRect();
      const next = {
        left: rect.left - root.left,
        top: rect.top - root.top,
        width: rect.width,
        height: rect.height,
        onEdge: dock?.dataset.side === "right" && !dock.hasAttribute("data-fullscreen"),
      };
      const before = bounds.get(id);
      if (
        before &&
        next.left === before.left &&
        next.top === before.top &&
        next.width === before.width &&
        next.height === before.height &&
        next.onEdge === before.onEdge
      )
        return;
      bounds.set(id, next);
      changed();
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(host);
    if (content) observer.observe(content);
    // Grown over the page and back, it may end at the size it had.
    const grown = new MutationObserver(measure);
    if (dock) grown.observe(dock, { attributes: true, attributeFilter: ["data-fullscreen"] });
    content?.addEventListener("transitionend", measure);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      grown.disconnect();
      content?.removeEventListener("transitionend", measure);
      window.removeEventListener("resize", measure);
      const placed = docks.at(-1) === measure;
      docks.splice(docks.indexOf(measure), 1);
      if (!placed) return;
      if (docks.length > 0) return docks.at(-1)!();
      anchors.delete(id);
      bounds.delete(id);
      changed();
    };
  }, [id, active]);
  return (
    <div
      ref={anchor}
      className="h-full min-h-0 w-full"
      aria-owns={active ? slotDomId(id) : undefined}
    />
  );
}

export function SessionAppDockBody({
  page,
  sessionId,
  active,
}: {
  page: OpenPage;
  sessionId: string;
  active: boolean;
}) {
  const chat = useContext(ChatSessionContext);
  const resource = page.resourceHost;
  if (resource && chat && contextual?.resolve(page.path)) {
    return (
      <PageIdentity.Provider value={{ ...page, sessionHost: resource }}>
        <ChatSessionContext.Provider value={{ ...chat, selected: resource.session }}>
          <contextual.Body page={page} sessionId={resource.session.sessionId} active={active} />
        </ChatSessionContext.Provider>
      </PageIdentity.Provider>
    );
  }
  if (contextual?.resolve(page.path))
    return <contextual.Body page={page} sessionId={sessionId} active={active} />;
  // Reparenting a running iframe reloads its document. Its original shell slot follows
  // the actual dock body, leaving tab navigation, scrolling and resizing to the dock.
  return <DockAppAnchor id={page.id} active={active} />;
}
