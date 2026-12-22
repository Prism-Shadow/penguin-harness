import type { ReactNode } from "react";
import type { AgentConfigResponse } from "@prismshadow/penguin-library-agent/types";
import {
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  InfoPopover,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { Tip } from "./kit-parts";

/** A label over its value, the overview's read-only shape. */
export function AgentOverviewField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-sm font-medium">{label}</p>
      <div className="text-sm text-muted-foreground">{children}</div>
    </div>
  );
}

/**
 * A card header's actions on a phone: one row under the title (and the description), from the
 * leading edge, where beside the title they would get half the card and stack.
 */
export const CARD_ACTION_UNDER_TITLE =
  "max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:mt-2 max-sm:h-auto max-sm:max-w-none max-sm:justify-start max-sm:justify-self-start";

/** The header of a card whose actions go under the title on a phone: one column there. */
export const CARD_HEADER_STACKED = "max-sm:grid-cols-1!";

/** State identity is readable for every Agent. Only writable Agents supply transfer actions. */
export function AgentStateSection({
  data,
  children,
}: {
  data: AgentConfigResponse;
  children?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className={CARD_HEADER_STACKED}>
        <CardTitle className="flex items-center gap-1">
          {S.agent.stateTitle}
          {children && (
            <InfoPopover subject={S.agent.stateTitle}>{S.agent.transferDesc}</InfoPopover>
          )}
        </CardTitle>
        {children && <CardAction className={CARD_ACTION_UNDER_TITLE}>{children}</CardAction>}
      </CardHeader>
      <CardContent>
        {/* On a phone each label sits over its value, so the path gets the card's full width. */}
        <DescriptionList className="max-sm:grid-cols-1">
          <DescriptionListItem>
            <DescriptionListTerm>{S.agent.stateVersion}</DescriptionListTerm>
            <DescriptionListDetails className="font-mono">
              v{data.config.version}
            </DescriptionListDetails>
          </DescriptionListItem>
          {/* Label, path and copy button share one centre line. */}
          <DescriptionListItem className="items-center">
            <DescriptionListTerm>{S.agent.stateDir}</DescriptionListTerm>
            <DescriptionListDetails>
              <span className="flex min-w-0 items-center gap-1">
                <span className="min-w-0 flex-1 font-mono text-xs leading-relaxed break-all">
                  {data.stateDir}
                </span>
                <Tip label={S.agent.copyStateDir}>
                  <CopyButton
                    value={data.stateDir}
                    aria-label={S.agent.copyStateDir}
                    size="icon-xs"
                    className="shrink-0"
                  />
                </Tip>
              </span>
            </DescriptionListDetails>
          </DescriptionListItem>
        </DescriptionList>
      </CardContent>
    </Card>
  );
}
