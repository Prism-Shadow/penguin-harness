/**
 * Settings › This device: which browser the Agents drive, Built-in or System Chrome. Only the
 * desktop app offers both (GET /backend's `choices`), so the card is there only then. It applies
 * on the click, like the Browser panel's own choice; an Agent at work refuses it with a toast.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import type { BrowserBackend, BrowserBackendResponse } from "@prismshadow/penguin-server/api";
import {
  InsetGroup,
  InsetGroupContent,
  InsetGroupFootnote,
  Item,
  ItemActions,
  ItemContent,
  ItemTitle,
  Segmented,
  SegmentedItem,
} from "@prismshadow/penguin-kit";
import * as api from "./api";
import { S } from "./strings";
import { switchBrowserBackend } from "./browser-actions";
import { browserState, subscribeBrowser } from "./browser-store";

export function BrowserBackendSection() {
  const [choice, setChoice] = useState<BrowserBackendResponse | null>(null);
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
      <InsetGroupContent>
        <Item size="sm" data-settings-anchor="agent-browser">
          <ItemContent>
            <ItemTitle id="agent-browser-label" className="font-normal">
              {S.browserSettings.backend}
            </ItemTitle>
          </ItemContent>
          <ItemActions>
            <Segmented
              size="sm"
              aria-labelledby="agent-browser-label"
              value={choice.backend}
              onValueChange={(next) => {
                if (next !== choice.backend) void switchBrowserBackend(next as BrowserBackend);
              }}
            >
              <SegmentedItem value="builtin">{S.builtinBrowser.backendBuiltin}</SegmentedItem>
              <SegmentedItem value="chrome">{S.builtinBrowser.backendChrome}</SegmentedItem>
            </Segmented>
          </ItemActions>
        </Item>
      </InsetGroupContent>
      <InsetGroupFootnote>{S.browserSettings.backendInfo}</InsetGroupFootnote>
    </InsetGroup>
  );
}
