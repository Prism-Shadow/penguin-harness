import { CrashBoundary, type CrashBoundaryProps } from "@prismshadow/penguin-kit";
import { exceptionReport, openReport } from "./report";
import { S } from "./strings";

/** Keep report creation lazy and inside the host's redaction and route policy. */
export function AppCrashBoundary(
  props: Pick<CrashBoundaryProps, "className" | "children" | "resetKey">,
) {
  const t = S.report;
  return (
    <CrashBoundary
      {...props}
      title={t.crashed}
      reloadLabel={t.reload}
      report={{
        label: t.action,
        onOpen: (error, componentStack) =>
          openReport(
            exceptionReport(error, { what: "the page crashed while rendering", componentStack }),
          ),
      }}
    />
  );
}
