/** The blocks that hold others and carry a state of their own: tabs, a fold, a callout. */
import { useId, useState } from "react";
import type { ReactNode } from "react";
import type { FloeCalloutProps, FloeDetailsProps } from "@prismshadow/floe";
import { ICON_SIZE } from "../../../icon-scale";
import { Chevron } from "../../icons/chevron/chevron";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { Fold } from "../../layout/fold/fold";
import { Tabs } from "../../navigation/tabs/tabs";
import { useFloeStrings } from "./host";
import { Plate, useFloeDepth } from "./plate";
import { TONE_MARK } from "./tone";

export interface TabPanel {
  key: string;
  label: string;
  body: ReactNode;
}

/** Every panel stays mounted, so a fold or a table opened in one is as it was on return. */
export function FloeTabs({ panels, busy }: { panels: readonly TabPanel[]; busy: boolean }) {
  const t = useFloeStrings();
  const [picked, setPicked] = useState<string | null>(null);
  const active = panels.some((panel) => panel.key === picked) ? picked : (panels[0]?.key ?? null);
  return (
    <Plate kind="Tabs" label={t.tabs} busy={busy}>
      <div className="floe-tabs">
        <Tabs
          items={panels.map(({ key, label }) => ({ key, label }))}
          active={active ?? ""}
          onChange={setPicked}
        />
      </div>
      {panels.map((panel) => (
        <div
          key={panel.key}
          role="tabpanel"
          aria-label={panel.label}
          hidden={panel.key !== active}
          className="floe-stack"
        >
          {panel.body}
        </div>
      ))}
    </Plate>
  );
}

export function FloeDetails({
  title,
  open: startsOpen,
  busy,
  children,
}: FloeDetailsProps & { busy: boolean; children?: ReactNode }) {
  // The reply only says how it starts; once the reader has touched it, it is theirs.
  const [touched, setTouched] = useState<boolean | null>(null);
  const open = touched ?? startsOpen;
  const id = useId();
  return (
    <Plate kind="Details" label={title} busy={busy}>
      <div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setTouched(!open)}
          className="floe-details-title"
        >
          <Chevron open={open} />
          <span className="min-w-0">{title}</span>
        </button>
        <div id={id}>
          <Fold open={open}>
            <div className="floe-stack floe-details-body">{children}</div>
          </Fold>
        </div>
      </div>
    </Plate>
  );
}

/** One thing not to miss: its tone is said by the mark and its name, never by colour alone. */
export function FloeCallout({
  tone,
  title,
  busy,
  children,
}: FloeCalloutProps & { busy: boolean; children?: ReactNode }) {
  const t = useFloeStrings();
  const depth = useFloeDepth();
  const mark = tone === "neutral" ? undefined : TONE_MARK[tone];
  const word = tone === "neutral" ? undefined : t.tone[tone];
  const body = (
    <div className="floe-callout" data-tone={tone}>
      {mark !== undefined && (
        <span role="img" aria-label={word} className={`floe-callout-mark ${mark.tint} ${mark.ink}`}>
          <GlyphIcon d={mark.glyph} size={ICON_SIZE.navRow} />
        </span>
      )}
      <div className="floe-callout-body">
        {title !== undefined && <div className="floe-title">{title}</div>}
        <div className="floe-stack">{children}</div>
      </div>
    </div>
  );
  if (depth > 0) return body;
  return (
    <Plate kind="Callout" label={title ?? word ?? ""} busy={busy}>
      {body}
    </Plate>
  );
}
