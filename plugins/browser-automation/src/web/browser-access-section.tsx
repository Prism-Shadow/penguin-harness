/**
 * Settings › Agent permissions, the browser: which one the Agents use, chosen by name where there
 * is a choice (the desktop app) and only named where there is none; whether the user may click while an Agent
 * drives it; and the Chromes they paired. All of it is the user's own. The parts keep the names the
 * older pages gave them (`browserBackend`, `browser`), so a link to one lands on it here.
 */
import { useEffect, useId, useState, useSyncExternalStore } from "react";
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
import { AppWindowIcon, GlobeIcon } from "kubai-icons-react/line";
import * as api from "./api";
import { switchBrowserBackend } from "./browser-actions";
import { OwnChromeConfirm } from "./chrome-confirm";
import { SettingRow } from "./browser-kit";
import { PairedCard, UserInputRow } from "./browser-section";
import { browserState, subscribeBrowser } from "./browser-store";
import { S } from "./strings";

const BROWSERS: readonly BrowserBackend[] = ["builtin", "chrome"];

const nameOf = (browser: BrowserBackend) => S.browserSettings.choice[browser];
const noteOf = (browser: BrowserBackend) => S.browserSettings.choice[`${browser}Note`];

/**
 * Which browser: a card each, applied on the click, the user's own Chrome after a question; an Agent
 * at work refuses it with a toast.
 */
function BrowserCards({ current, labelledBy }: { current: BrowserBackend; labelledBy: string }) {
  const id = useId();
  const [asking, setAsking] = useState(false);
  const cards = (
    <RadioGroup
      aria-labelledby={labelledBy}
      value={current}
      onValueChange={(next) => {
        if (next === current) return;
        if (next === "chrome") setAsking(true);
        else void switchBrowserBackend(next as BrowserBackend);
      }}
      className="grid gap-3 @md:grid-cols-2"
    >
      {BROWSERS.map((browser) => (
        <FieldLabel key={browser} htmlFor={`${id}-${browser}`}>
          <Field orientation="horizontal" className="h-full items-start">
            <RadioGroupItem
              value={browser}
              id={`${id}-${browser}`}
              aria-describedby={`${id}-${browser}-note`}
            />
            <FieldContent>
              <FieldTitle>{nameOf(browser)}</FieldTitle>
              <FieldDescription id={`${id}-${browser}-note`} className="text-xs">
                {noteOf(browser)}
              </FieldDescription>
            </FieldContent>
          </Field>
        </FieldLabel>
      ))}
    </RadioGroup>
  );
  return (
    <>
      {cards}
      <OwnChromeConfirm
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => void switchBrowserBackend("chrome")}
      />
    </>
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
                icon={choice.backend === "chrome" ? AppWindowIcon : GlobeIcon}
                label={S.browserSettings.backend}
                description={S.browserSettings.choice.alone(noteOf(choice.backend))}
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
