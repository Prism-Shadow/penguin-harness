/**
 * Settings › Agent permissions, the browser: which one the Agents use, by picture where there is a
 * choice (the desktop app) and named where there is none; whether the user may click while an Agent
 * drives it; and the Chromes they paired. All of it is the user's own. The parts keep the names the
 * older pages gave them (`browserBackend`, `browser`), so a link to one lands on it here.
 */
import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import type { BrowserBackend, BrowserBackendResponse } from "@prismshadow/penguin-server/api";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  RadioGroup,
  RadioGroupItem,
} from "@prismshadow/penguin-kit";
import { ChromeIcon, GlobeIcon } from "kubai-icons-react/line";
import * as api from "./api";
import { switchBrowserBackend } from "./browser-actions";
import { SettingRow } from "./browser-kit";
import { PairedCard, UserInputRow } from "./browser-section";
import { browserState, subscribeBrowser } from "./browser-store";
import { S } from "./strings";

const BROWSERS: readonly BrowserBackend[] = ["builtin", "chrome"];

const bar = "block rounded-full bg-muted-foreground/30";

/** The built-in browser: a page beside the conversation, in one window. */
function BuiltinPicture() {
  return (
    <span className="flex h-full gap-1.5 bg-muted p-2.5">
      <span className="flex flex-1 flex-col gap-1.5 rounded-md bg-background p-2">
        <span className={`${bar} h-1.5 w-2/3`} />
        <span className={`${bar} h-1.5 w-1/2`} />
        <span className="mt-auto h-3 rounded-sm bg-muted" />
      </span>
      <span className="flex flex-1 items-center justify-center rounded-md bg-background text-info ring-2 ring-info/40">
        <GlobeIcon aria-hidden size={20} strokeWidth={1.75} trigger="none" />
      </span>
    </span>
  );
}

/** The user's Chrome: a window of its own, with one tab among others the Agent's. */
function ChromePicture() {
  return (
    <span className="flex h-full flex-col bg-muted p-2.5">
      <span className="flex gap-1 px-1.5">
        <span className="h-3 w-8 rounded-t-sm bg-background/50" />
        <span className="h-3 w-8 rounded-t-sm bg-background" />
        <span className="h-3 w-8 rounded-t-sm bg-background/50" />
      </span>
      <span className="flex flex-1 items-center justify-center rounded-md bg-background text-info ring-2 ring-info/40">
        <ChromeIcon aria-hidden size={20} strokeWidth={1.75} trigger="none" />
      </span>
    </span>
  );
}

const PICTURE: Readonly<Record<BrowserBackend, () => ReactNode>> = {
  builtin: BuiltinPicture,
  chrome: ChromePicture,
};

const nameOf = (browser: BrowserBackend) => S.browserSettings.choice[browser];
const noteOf = (browser: BrowserBackend) => S.browserSettings.choice[`${browser}Note`];

/** Which browser: a card each, applied on the click; an Agent at work refuses it with a toast. */
function BrowserCards({ current, labelledBy }: { current: BrowserBackend; labelledBy: string }) {
  const id = useId();
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      value={current}
      onValueChange={(next) => {
        if (next !== current) void switchBrowserBackend(next as BrowserBackend);
      }}
      className="grid gap-3 @md:grid-cols-2"
    >
      {BROWSERS.map((browser) => {
        const Picture = PICTURE[browser];
        return (
          <FieldLabel key={browser} htmlFor={`${id}-${browser}`} className="overflow-hidden">
            <Field className="h-full gap-0 p-0!">
              {/* The picture is decoration: the title names the choice. */}
              <div aria-hidden className="h-24 border-b">
                <Picture />
              </div>
              <div className="flex items-start gap-2 px-3 py-2.5">
                <RadioGroupItem
                  value={browser}
                  id={`${id}-${browser}`}
                  aria-describedby={`${id}-${browser}-note`}
                  className="mt-0.5"
                />
                <FieldContent>
                  <FieldTitle>{nameOf(browser)}</FieldTitle>
                  <FieldDescription id={`${id}-${browser}-note`} className="text-xs">
                    {noteOf(browser)}
                  </FieldDescription>
                </FieldContent>
              </div>
            </Field>
          </FieldLabel>
        );
      })}
    </RadioGroup>
  );
}

export function BrowserAccessSection() {
  const labelId = useId();
  const [choice, setChoice] = useState<BrowserBackendResponse | null>(null);
  const readBackend = () => browserState().backend;
  const backend = useSyncExternalStore(subscribeBrowser, readBackend, readBackend);
  useEffect(() => {
    api
      .getBrowserBackend()
      .then(setChoice)
      .catch(() => setChoice(null));
  }, [backend]);
  const choosable = choice !== null && BROWSERS.every((b) => choice.choices.includes(b));

  return (
    <div className="flex flex-col gap-6">
      <InsetGroup data-settings-anchor="browserBackend" className="scroll-mt-6">
        <InsetGroupLabel>{S.settings.browserTitle}</InsetGroupLabel>
        <InsetGroupContent>
          {choosable ? (
            <div
              data-settings-anchor="agent-browser"
              className="@container flex flex-col gap-3 px-4 py-4"
            >
              <span id={labelId} className="text-sm">
                {S.browserSettings.backend}
              </span>
              <BrowserCards current={choice.backend} labelledBy={labelId} />
            </div>
          ) : (
            choice !== null && (
              <SettingRow
                anchor="agent-browser"
                icon={choice.backend === "chrome" ? ChromeIcon : GlobeIcon}
                label={S.browserSettings.backend}
                description={`${noteOf(choice.backend)} ${S.browserSettings.choice.only}`}
              >
                <span className="text-sm text-muted-foreground">{nameOf(choice.backend)}</span>
              </SettingRow>
            )
          )}
          <UserInputRow />
        </InsetGroupContent>
      </InsetGroup>
      <div data-settings-anchor="browser" className="flex scroll-mt-6 flex-col gap-6">
        <PairedCard />
      </div>
    </div>
  );
}
