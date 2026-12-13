/**
 * Company mode says it is a beta in one place: a small outline Badge reading "Beta" beside
 * "Company" in the Development | Company work-mode switch, which is the one control that names
 * the mode itself and is in view on every page of both modes. The switch folds its text into the
 * option's accessible name, so the tag is hidden from assistive technology; its hint says what
 * the beta means and asks for reports. A standing condition is a badge, not a toast over the
 * page (Patterns: notification hierarchy), so entering the mode raises none.
 */
import { Badge, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

/** The beta tag on the "Company" option, its tooltip saying what the beta means. */
export function CompanyBetaBadge() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Badge
            aria-hidden
            variant="outline"
            className="h-4 px-1.5 text-xs font-medium text-muted-foreground"
          />
        }
      >
        {S.company.beta}
      </TooltipTrigger>
      <TooltipContent>{S.company.betaTitle}</TooltipContent>
    </Tooltip>
  );
}
