import { useEffect, useState, type ReactNode } from "react";
import { Alert, AlertDescription, Skeleton } from "@prismshadow/penguin-kit";
import { failureNode, S } from "@prismshadow/penguin-web/internal";

export const PROJECT_SETTINGS_SCOPE = "project-settings";

/**
 * What a page reads once, as it opens: the dialog is made anew for another Project. `what` names
 * the read in the report of a failure.
 */
export function usePageRead<T>(read: () => Promise<T>, what: string) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  useEffect(() => {
    let left = false;
    read().then(
      (answer) => {
        if (!left) setValue(answer);
      },
      (e: unknown) => {
        if (!left) setError(failureNode(e, { what }));
      },
    );
    return () => {
      left = true;
    };
  }, []);
  return { value, setValue, error };
}

/** The page in place of its content: why it could not be read, or `rows` of the size to come. */
export function PageLoading({
  error,
  rows,
  className,
}: {
  error: ReactNode;
  rows: readonly string[];
  className: string;
}) {
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  return (
    <div className={`flex flex-col ${className}`} aria-busy="true" aria-label={S.common.loading}>
      {rows.map((row, i) => (
        <Skeleton key={i} className={row} />
      ))}
    </div>
  );
}
