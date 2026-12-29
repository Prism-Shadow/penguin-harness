/**
 * What Settings hands a contributed page (`SettingsPageProps`): the way to other pages, the way to
 * its own sub-pages, what it keeps while the reader is elsewhere, and the room under its scroller.
 */
import { useMemo } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import type { SettingsPageProps } from "@prismshadow/penguin-web-plugin";
import { settingsPath, useAuth, type SettingsCategoryKey } from "@prismshadow/penguin-web/internal";
import { useSettingsNavigation } from "./settings-navigation";

/** Each page's kept things, by its key; someone else signing in starts over. */
const pages = new Map<string, Map<string, unknown>>();
let owner: string | null = null;

export function keptFor(user: string | null, key: string): Map<string, unknown> {
  if (owner !== user) {
    pages.clear();
    owner = user;
  }
  let kept = pages.get(key);
  if (kept === undefined) pages.set(key, (kept = new Map()));
  return kept;
}

/** The props of the contributed page `key`; `category` is the one it joins, if it joins one. */
export function useSectionProps(
  key: string,
  category: SettingsCategoryKey | null = null,
): SettingsPageProps {
  const navigate = useNavigate();
  const settings = useSettingsNavigation();
  const open = settings?.open;
  const foot = settings?.foot ?? null;
  const user = useAuth().user?.userId ?? null;
  return useMemo(
    () => ({
      openPage: (page) => open?.(page),
      openSubPage: (name) => {
        if (category === null) return;
        if (name !== null) void navigate(settingsPath({ category, sub: [key, name] }));
        else void navigate(settingsPath({ category, anchor: key }), { replace: true });
      },
      kept: keptFor(user, key),
      foot: (content) => (foot === null ? null : createPortal(content, foot)),
    }),
    [navigate, open, user, key, category, foot],
  );
}
