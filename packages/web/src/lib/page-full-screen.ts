import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import type { OpenPage } from "./page-layout";

/**
 * A system app is drawn by the app's own routes: an address of the same app reached in full screen
 * (a tab, a detail) stays in it, and gets the state that says so. An entry full screen was left
 * from is over: Back and Forward show the app in its place.
 */
export function useNativeFullScreen(current: OpenPage | null, path: string, contentPath: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const currentId = current?.id;
  const cameBy = useNavigationType();
  const native = useRef<{ id: string; returnTo: string; entries: Set<string> } | null>(null);
  const ended = useRef(new Set<string>());
  const saysNative =
    current?.kind === "system" &&
    location.state?.nativeAppFullScreen === current.id &&
    !ended.current.has(location.key);
  const movedInside =
    current?.kind === "system" &&
    !saysNative &&
    cameBy !== "POP" &&
    native.current?.id === current.id;
  const nativeFullScreen = saysNative || movedInside;
  const fullScreenFrom: string = movedInside
    ? native.current!.returnTo
    : (location.state?.returnTo ?? contentPath);
  useLayoutEffect(() => {
    if (!nativeFullScreen || !currentId) {
      native.current = null;
      return;
    }
    const entries = native.current?.id === currentId ? native.current.entries : new Set<string>();
    native.current = {
      id: currentId,
      returnTo: fullScreenFrom,
      entries: entries.add(location.key),
    };
    if (!movedInside) return;
    const state = {
      ...location.state,
      nativeAppFullScreen: currentId,
      returnTo: fullScreenFrom,
    };
    void navigate(path, { replace: true, state });
  }, [location.key, nativeFullScreen]);
  // Come back to, an entry that is over stops saying it: a reload there, and Settings opened from it,
  // lead to the app in its place too.
  useLayoutEffect(() => {
    if (!ended.current.has(location.key)) return;
    const { nativeAppFullScreen: _, returnTo: __, ...state } = location.state ?? {};
    void navigate(path, { replace: true, state });
  }, [location.key]);
  /** Leaving it: none of its entries says it any more. */
  const endNativeFullScreen = () => {
    for (const key of native.current?.entries ?? []) ended.current.add(key);
    native.current = null;
  };
  return { nativeFullScreen, endNativeFullScreen };
}
