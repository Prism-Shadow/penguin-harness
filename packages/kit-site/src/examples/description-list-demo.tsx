import {
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

import { machines, models, sessionClock, sessions } from "../blocks/demo-data"

// The running session on build-box-02 (sessions.migrate in the shared demo data).
const session = sessions.migrate

export function DescriptionListDemo() {
  return (
    <DescriptionList className="w-full max-w-md">
      <DescriptionListItem>
        <DescriptionListTerm>Model</DescriptionListTerm>
        <DescriptionListDetails>{models[session.model].name}</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Machine</DescriptionListTerm>
        <DescriptionListDetails>{machines.buildBox.name}</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Workspace</DescriptionListTerm>
        {/* A path breaks after a slash, never inside a name such as penguin-harness. */}
        <DescriptionListDetails className="font-mono text-xs">
          ~/Developer/
          <wbr />
          <span className="whitespace-nowrap">penguin-harness/</span>
          <wbr />
          packages/kit
        </DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Started</DescriptionListTerm>
        <DescriptionListDetails>{`Today at ${sessionClock(session, "en")}`}</DescriptionListDetails>
      </DescriptionListItem>
      <DescriptionListItem>
        <DescriptionListTerm>Tokens</DescriptionListTerm>
        <DescriptionListDetails>
          {((session.tokensK ?? 0) * 1000).toLocaleString("en-US")}
        </DescriptionListDetails>
      </DescriptionListItem>
    </DescriptionList>
  )
}
