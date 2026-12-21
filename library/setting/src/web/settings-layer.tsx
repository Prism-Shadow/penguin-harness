/**
 * The Settings dialog, mounted once beside every page (`WebAppModule.layers`): it opens on a
 * request (lib/settings-request.ts) — the account menu's Settings row, or a host asking for a
 * page — on the page the request names, else the viewer's first.
 */
import { useEffect, useRef, useState } from "react";
import {
  createDeferredAction,
  onSettingsRequest,
  type DeferredActionController,
  type SettingsSectionKey,
} from "@prismshadow/penguin-web/internal";
import { SettingsDialog } from "./settings-dialog";

export function SettingsLayer() {
  const [open, setOpen] = useState(false);
  /** The page the last request asked for; undefined = the viewer's first. */
  const [section, setSection] = useState<SettingsSectionKey | undefined>(undefined);
  const deferredRef = useRef<DeferredActionController | null>(null);
  useEffect(() => {
    const deferred =
      deferredRef.current ??
      (deferredRef.current = createDeferredAction((fn) => {
        fn();
      }));
    const unsub = onSettingsRequest((request) => {
      deferred.schedule(() => {
        setSection(request.section);
        setOpen(true);
      });
    });
    return () => {
      unsub();
      deferred.cancel();
    };
  }, []);
  return (
    <SettingsDialog
      open={open}
      onClose={() => {
        deferredRef.current?.cancel();
        setOpen(false);
      }}
      {...(section !== undefined ? { section } : {})}
    />
  );
}
