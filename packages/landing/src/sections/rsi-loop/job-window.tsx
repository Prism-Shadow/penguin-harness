/**
 * The job on its way round the loop, as the app shows it: the conversation with the agent on the
 * left, the support bot it writes on the right. Everything has its place from the start and only
 * comes in, so no line moves while it is read. `beats` says how much has happened
 * (lib/loop-story.ts); with all of them this is the whole story at a glance.
 */
import type { ReactNode } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import type { SiteGlyphName } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { BEATS } from "../../lib/loop-story";
import {
  ProductWindow,
  UserMessage,
  WindowBar,
} from "../../components/product-window/product-window";
import { MadeAppMark } from "../../components/app-mark";
import { EvolveIcon, ExploreIcon } from "../../components/icons";

/** How the first try did on the four rules; the retest passes them all. */
const FIRST = [true, false, true, false];

/** The place of a beat's `nth` happening. */
const beat = (name: (typeof BEATS)[number], nth = 0) => BEATS.indexOf(name) + nth + 1;

function Mark({ ok, on }: { ok: boolean; on: boolean }) {
  return (
    <span className="job-mark" data-on={on} data-ok={ok}>
      <SiteGlyph name={ok ? "check" : "cross"} width={14} height={14} strokeWidth={3} />
    </span>
  );
}

function Come({
  on,
  className,
  children,
}: {
  on: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`job-come ${className ?? ""}`} data-on={on}>
      {children}
    </div>
  );
}

function Known({ icon, children }: { icon: SiteGlyphName; children: ReactNode }) {
  return (
    <li>
      <SiteGlyph name={icon} width={14} height={14} />
      {children}
    </li>
  );
}

export function JobWindow({ beats }: { beats: number }) {
  const T = S.rsiLoop;
  const D = T.demo;
  const has = (at: number) => beats >= at;
  return (
    <div role="img" aria-label={`${D.label}. ${D.picture}`}>
      <ProductWindow className="job">
        <WindowBar>
          {D.chat}
          <span className="job-demo">{D.label}</span>
        </WindowBar>
        <div className="job-chat">
          <UserMessage>{D.task}</UserMessage>
          <div className="job-known">
            <span>
              <ExploreIcon className="h-4 w-4" />
              {T.explore.name}
            </span>
            <ul>
              <Known icon="user">{D.known.habit}</Known>
              <Known icon="globe">{D.known.research}</Known>
            </ul>
          </div>
          <div className="job-card">
            <div className="job-row job-head">
              <span>
                <EvolveIcon className="h-4 w-4" />
                {D.rules}
              </span>
              <span>{D.first}</span>
              <span data-soft={!has(beat("retest"))}>{D.again}</span>
            </div>
            {D.checks.map((rule, i) => (
              <div key={rule} className="job-row">
                <span>{rule}</span>
                <Mark ok={FIRST[i]!} on={has(beat("score", i))} />
                <Mark ok on={has(beat("marks", i))} />
              </div>
            ))}
            <Come on={has(beat("improve"))} className="job-lesson">
              <SiteGlyph name="pencil" width={14} height={14} />
              {D.lesson}
            </Come>
          </div>
          <div className="job-verdict">
            <Come on={has(beat("better"))} className="job-better">
              <SiteGlyph name="check" width={14} height={14} strokeWidth={3} />
              {D.better}
            </Come>
            <span>{D.same}</span>
          </div>
        </div>
        <div className="job-app">
          <p className="job-app-bar">
            <MadeAppMark tile="teal" size={20}>
              <SiteGlyph name="bubbleLines" width={12} height={12} />
            </MadeAppMark>
            {D.bot.name}
          </p>
          {(["first", "again"] as const).map((round) => (
            <Come
              key={round}
              on={has(beat(round === "first" ? "try" : "retest"))}
              className="job-round"
            >
              <span className="job-tag">{D[round]}</span>
              <p className="job-customer">{D.bot[round].ask}</p>
              <p className="job-reply" data-better={round === "again"}>
                {D.bot[round].reply}
              </p>
            </Come>
          ))}
          <p className="job-field">{D.bot.field}</p>
        </div>
      </ProductWindow>
    </div>
  );
}
