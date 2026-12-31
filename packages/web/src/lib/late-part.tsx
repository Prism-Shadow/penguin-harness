/**
 * The place of a part whose code comes with its first use. When the code doesn't come, only this place
 * says so and the page around it stays. A browser keeps a failed `import()` for as long as the page
 * lives, so the way out is a reload.
 */
import type { ReactNode } from "react";
import { Alert, AlertAction, AlertDescription, AlertTitle, Button } from "@prismshadow/penguin-kit";
import { CircleAlertIcon } from "lucide-react";
import { ErrorBoundary } from "../rescue/error-boundary";
import { S } from "./strings";

/** A failed `import()` in the words of Chromium, Firefox and WebKit. */
const UNLOADED = /dynamically imported module|Importing a module script failed/;

function Unloaded({ error }: { error: unknown }) {
  if (!UNLOADED.test(String(error))) throw error; // A fault in the part itself is the page's to tell.
  return (
    <Alert role="alert" variant="destructive" data-unloaded="">
      <CircleAlertIcon />
      <AlertTitle>{S.latePart.failed}</AlertTitle>
      <AlertDescription className="text-wrap">{S.latePart.body}</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
          {S.report.reload}
        </Button>
      </AlertAction>
    </Alert>
  );
}

export function LatePart({
  room,
  children,
}: {
  /** The class of the height that is kept for the part: the notice stands in it, so nothing moves. */
  room: string;
  children: ReactNode;
}) {
  return (
    <ErrorBoundary
      fallback={(error) => (
        <div className={`content-center ${room}`}>
          <Unloaded error={error} />
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
