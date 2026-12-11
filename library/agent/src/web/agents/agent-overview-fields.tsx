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
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          {S.agent.stateTitle}
          {children && <InfoPopover subject={S.agent.stateTitle}>{S.agent.transferDesc}</InfoPopover>}
        </CardTitle>
        {children && <CardAction>{children}</CardAction>}
      </CardHeader>
      <CardContent>
        <DescriptionList>
          <DescriptionListItem>
            <DescriptionListTerm>{S.agent.stateVersion}</DescriptionListTerm>
            <DescriptionListDetails className="font-mono">v{data.config.version}</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>{S.agent.stateDir}</DescriptionListTerm>
            <DescriptionListDetails>
              <span className="flex min-w-0 items-start gap-1">
                <span className="min-w-0 flex-1 font-mono text-xs leading-6 break-all">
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
