/**
 * An app's tab in a conversation's panel while its window is not up: that the app is opening, or
 * that the App Center has no such app (removed or hidden since the tab was left), with the way to
 * the App Center. A tab brought back by a reload stays and says so; its × closes it.
 */
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  Spinner,
} from "@prismshadow/penguin-kit";
import { LayoutGridIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

export function DockedAppStatus({ gone, onAppCenter }: { gone: boolean; onAppCenter: () => void }) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">{gone ? <LayoutGridIcon /> : <Spinner />}</EmptyMedia>
        <EmptyDescription role="status">
          {gone ? S.appCenter.appGone : S.workbenches.loadingPage}
        </EmptyDescription>
      </EmptyHeader>
      {gone && (
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={onAppCenter}>
            {S.dock.openAppCenter}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
