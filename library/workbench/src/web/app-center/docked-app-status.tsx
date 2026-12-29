/** An app's tab in a conversation's panel while its window is not up: opening, or gone. */
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@prismshadow/penguin-kit";
import { LayoutGridIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { AppOpening } from "../workbenches";

export function DockedAppStatus({ gone, onAppCenter }: { gone: boolean; onAppCenter: () => void }) {
  if (!gone) return <AppOpening />;
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LayoutGridIcon />
        </EmptyMedia>
        <EmptyDescription role="status">{S.appCenter.appGone}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" variant="outline" onClick={onAppCenter}>
          {S.dock.openAppCenter}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
