/**
 * An approval being made in a browser: the agent's pointer, the product's own drawing of it, goes
 * from field to field, and what it fills in appears where it stops.
 */
import { useLayoutEffect, useRef } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import type { SiteGlyphName } from "@prismshadow/penguin-ui/site";
import {
  AgentCursor,
  placeAgentCursor,
} from "../../../../../ui/src/components/feedback/agent-cursor/agent-cursor";
import "../../../../../ui/src/components/feedback/agent-cursor/agent-cursor.css";
import { useWidth } from "../../../lib/use-width";
import { useCasesCopy } from "../strings";
import {
  after,
  ProductWindow,
  Reveal,
  WindowBar,
} from "../../../components/product-window/product-window";
import "./approval.css";

const FIELD_ICONS: readonly SiteGlyphName[] = ["cube", "coin", "paperclip"];
/** How long the pointer takes to its next target (approval.css moves it as long). */
const TRAVEL_MS = 650;
/** What it does there starts just after it arrives. */
const ACT_MS = TRAVEL_MS + 120;

/** The step the pointer stops at a target on; the last one is where it stays. */
const NAME = 2;
const FIELDS = 3;
const MANAGER = 4;
const FINANCE = 5;
const PUBLISH = 6;

export function ApprovalPicture({ step }: { step: number }) {
  const T = useCasesCopy().approval.art;
  const { ref: page, width } = useWidth<HTMLDivElement>(0);
  const cursor = useRef<HTMLDivElement>(null);
  const at = Math.min(Math.max(step, 1), PUBLISH);

  useLayoutEffect(() => {
    const box = page.current;
    const target = box?.querySelector(`[data-stop="${at}"]`);
    if (!box || !target || !cursor.current) return;
    const from = box.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const place = (pressed: boolean) =>
      placeAgentCursor(
        cursor.current!,
        {
          x: to.left - from.left + to.width * 0.88,
          y: to.top - from.top + to.height * 0.75,
          pressed,
        },
        from.width,
      );
    place(false);
    if (at === 1 || step > PUBLISH) return;
    const press = window.setTimeout(() => place(true), TRAVEL_MS);
    return () => window.clearTimeout(press);
  }, [at, step, page, width]);

  return (
    <div className="approval">
      <Reveal on={step >= 1} className="approval-frame">
        <div className="case-window">
          <div className="case-window-bar">
            <i />
            <i />
            <i />
            <span className="approval-address">
              <SiteGlyph name="globe" />
              {T.address}
            </span>
          </div>
          <div className="approval-page" ref={page}>
            <div className="approval-head">
              <p>{T.page}</p>
              <div
                className="approval-publish"
                data-stop={PUBLISH}
                data-done={step >= PUBLISH}
                style={after(ACT_MS)}
              >
                <span>{T.publish}</span>
                <span>
                  <SiteGlyph name="check" strokeWidth={3} />
                  {T.published}
                </span>
              </div>
            </div>
            <div className="approval-form">
              <p className="approval-label">{T.nameLabel}</p>
              <div
                className="approval-input"
                data-stop={NAME}
                data-active={at === NAME}
                style={after(TRAVEL_MS)}
              >
                <span className="approval-typed" data-on={step >= NAME} style={after(ACT_MS)}>
                  {T.name}
                </span>
              </div>
              <p className="approval-label">{T.fieldsLabel}</p>
              <div className="approval-fields" data-stop={FIELDS}>
                {T.fields.map((field, i) => (
                  <Reveal
                    key={field}
                    on={step >= FIELDS}
                    delay={ACT_MS + i * 200}
                    className="approval-field"
                  >
                    <SiteGlyph name={FIELD_ICONS[i]!} />
                    {field}
                  </Reveal>
                ))}
              </div>
            </div>
            <div className="approval-flow" data-stop={1}>
              <p className="approval-label">{T.flowLabel}</p>
              <ol>
                {T.flow.map((who, i) => {
                  const stop = [0, MANAGER, FINANCE][i]!;
                  return (
                    <li
                      key={who}
                      data-stop={stop || undefined}
                      data-on={step >= stop}
                      style={after(ACT_MS)}
                    >
                      <span className="approval-node">
                        <SiteGlyph name="user" />
                        {who}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
            <AgentCursor ref={cursor} name={T.cursor} />
          </div>
        </div>
      </Reveal>
    </div>
  );
}
