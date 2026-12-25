/**
 * Settings › Agent access: which browser the Agents drive, Built-in or System Chrome. Only the
 * desktop app offers both (GET /backend's `choices`), so the card is there only then. It applies
 * on the click, System Chrome after a question; an Agent at work refuses it with a toast.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import type { BrowserBackend, BrowserBackendResponse } from "@prismshadow/penguin-server/api";
import {
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import { AppWindowIcon } from "kubai-icons-react/line";
import { SettingRow } from "./browser-kit";
import * as api from "./api";
import { S } from "./strings";
import { switchBrowserBackend } from "./browser-actions";
import { OwnChromeConfirm } from "./chrome-confirm";
import { browserState, subscribeBrowser } from "./browser-store";

export function BrowserBackendSection() {
  const [choice, setChoice] = useState<BrowserBackendResponse | null>(null);
  const [asking, setAsking] = useState(false);
  const readBackend = () => browserState().backend;
  const backend = useSyncExternalStore(subscribeBrowser, readBackend, readBackend);
  useEffect(() => {
    api
      .getBrowserBackend()
      .then(setChoice)
      .catch(() => setChoice(null));
  }, [backend]);
  const choosable =
    choice !== null && choice.choices.includes("builtin") && choice.choices.includes("chrome");
  if (!choosable) return null;
  return (
    <InsetGroup>
      <InsetGroupLabel>{S.settings.browserTitle}</InsetGroupLabel>
      <InsetGroupContent>
        <SettingRow
          anchor="agent-browser"
          icon={AppWindowIcon}
          label={S.browserSettings.backend}
          labelId="agent-browser-label"
          description={S.browserSettings.backendInfo}
        >
          <Segmented
            size="sm"
            aria-labelledby="agent-browser-label"
            value={choice.backend}
            onValueChange={(next) => {
              if (next === choice.backend) return;
              if (next === "chrome") setAsking(true);
              else void switchBrowserBackend(next as BrowserBackend);
            }}
          >
            <SegmentedItem value="builtin">{S.builtinBrowser.backendBuiltin}</SegmentedItem>
            <SegmentedItem value="chrome">{S.builtinBrowser.backendChrome}</SegmentedItem>
          </Segmented>
        </SettingRow>
      </InsetGroupContent>
      <OwnChromeConfirm
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => void switchBrowserBackend("chrome")}
      />
    </InsetGroup>
  );
}
