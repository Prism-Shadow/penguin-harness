/**
 * What a settings entry says about itself while it is in use, on its plugin's page: work in
 * progress, what needs attention, quiet text for the rest. A notice's details fold under it,
 * collapsed (the sandbox's headline discloses why an installed backend is not in use).
 */
import type { PluginConfigEntry } from "@prismshadow/penguin-library-plugin/types";
import {
  Alert,
  AlertDescription,
  Fold,
  FoldContent,
  FoldTrigger,
  Status,
  StatusIcon,
  useKitStrings,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { localizedText, type Locale } from "@prismshadow/penguin-web/internal";

/**
 * An entry's live notices: a spinner for work in progress, a strip for what needs attention,
 * quiet text for the rest, each one's details folded under it.
 */
export function ConfigNotices({
  entry,
  title,
  locale,
}: {
  entry: PluginConfigEntry;
  /** The entry's title, which a fold's accessible name is about. */
  title: string;
  locale: Locale;
}) {
  const localized = (en: string | undefined, zh: string | undefined) =>
    en === undefined ? undefined : localizedText(locale, en, zh);
  const kit = useKitStrings();
  return (
    <>
      {(entry.notices ?? []).map((notice, i) => {
        const details = localized(notice.details, notice.detailsZh);
        const line =
          notice.tone === "progress" ? (
            <Status key={i} status="running" className="items-start gap-2 text-xs">
              <StatusIcon className="mt-px" />
              <span className="min-w-0 break-words text-muted-foreground">
                {localized(notice.text, notice.textZh)}
              </span>
            </Status>
          ) : notice.tone === "attention" ? (
            <Alert key={i} variant="warning">
              <TriangleAlertIcon />
              <AlertDescription>{localized(notice.text, notice.textZh)}</AlertDescription>
            </Alert>
          ) : (
            <p key={i} className="text-xs text-muted-foreground">
              {localized(notice.text, notice.textZh)}
            </p>
          );
        if (details === undefined) return line;
        // No title of its own to anchor a "?" to: the fold names itself.
        return (
          <div key={i} className="flex flex-col gap-1">
            {line}
            <Fold>
              <FoldTrigger size="xs" aria-label={kit.moreInfoAbout.replace("{subject}", title)}>
                {kit.moreInfo}
              </FoldTrigger>
              <FoldContent keepMounted>
                <p className="ps-5 text-xs break-words whitespace-pre-line text-muted-foreground">
                  {details}
                </p>
              </FoldContent>
            </Fold>
          </div>
        );
      })}
    </>
  );
}
