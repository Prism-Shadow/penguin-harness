/**
 * The Settings dialog, mounted once beside every page (`WebAppModule.layers`): it opens on a
 * request (lib/settings-request.ts) — the account menu's Settings row, or a host asking for a
 * page — on the page the request names, else the viewer's first.
 */
import { useEffect, useState } from "react";
import { onSettingsRequest, useDeferredAction } from "@prismshadow/penguin-web/internal";
import type { SettingsSectionKey } from "@prismshadow/penguin-web/internal";
import { SettingsDialog } from "./settings-dialog";

export function SettingsLayer() {
  const [open, setOpen] = useState(false);
  /** The page the last request asked for; undefined = the viewer's first. */
  const [section, setSection] = useState<SettingsSectionKey | undefined>(undefined);
  const { schedule, cancel } = useDeferredAction();
  useEffect(
    () =>
      onSettingsRequest((request) => {
        schedule(() => {
          setSection(request.section);
          setOpen(true);
        });
      }),
    [schedule],
  );
  return (
    <SettingsDialog
      open={open}
      onClose={() => {
        cancel();
        setOpen(false);
      }}
      {...(section !== undefined ? { section } : {})}
    />
  );
}
