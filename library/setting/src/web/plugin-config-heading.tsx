/**
 * A settings entry's head: its title with its description behind a "?", its store name, the
 * actions it offers
 * (what the deployment must do once on the machine, as buttons beside what each will do) and
 * its live notices — a spinner for work in progress, a strip for what needs attention, quiet
 * text for the rest; a notice's details fold under it, collapsed (the sandbox's headline
 * discloses why an installed backend is not in use). While the group's switch is off (as
 * drafted), only the title is drawn: the actions and notices concern the group in use.
 */
import type { PluginConfigEntry } from "@prismshadow/penguin-library-plugin/types";
import {
  Alert,
  AlertDescription,
  Button,
  Fold,
  FoldContent,
  FoldTrigger,
  InfoPopover,
  Status,
  StatusIcon,
  useKitStrings,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { localizedText, type Locale } from "@prismshadow/penguin-web/internal";
import { switchedOff } from "./plugin-config-draft";

export function ConfigHeading({
  entry,
  draft,
  nested,
  disabled,
  onAction,
  locale,
}: {
  entry: PluginConfigEntry;
  /** The entry's draft: with its `switch` field off, the actions and notices are hidden. */
  draft: Record<string, unknown> | undefined;
  /** Drawn inside another entry's card (a sandbox backend's group): a step smaller. */
  nested: boolean;
  disabled: boolean;
  onAction: (action: string) => void;
  locale: Locale;
}) {
  const localized = (en: string | undefined, zh: string | undefined) =>
    en === undefined ? undefined : localizedText(locale, en, zh);
  const title = localized(entry.configuration.title, entry.configuration.titleZh) ?? entry.name;
  // What the group is for sits behind a "?" beside its title.
  const description = localized(entry.configuration.description, entry.configuration.descriptionZh);
  const live = !switchedOff(entry, draft);
  return (
    <div className="flex flex-col gap-1.5">
      <div>
        <p
          className={`inline-flex items-center gap-1 font-medium ${nested ? "text-xs" : "text-sm"}`}
        >
          {title}
          {description !== undefined && <InfoPopover subject={title}>{description}</InfoPopover>}
        </p>
        <p className="font-mono text-xs text-muted-foreground">{entry.name}</p>
      </div>
      {live && (entry.actions ?? []).length > 0 && (
        <div className="flex flex-col gap-2">
          {(entry.actions ?? []).map((action) => {
            const description = localized(action.description, action.descriptionZh);
            return (
              <div key={action.id} className="flex items-start gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onAction(action.id)}
                >
                  {localized(action.title, action.titleZh) ?? action.title}
                </Button>
                {description !== undefined && (
                  <p className="pt-1 text-xs text-muted-foreground">{description}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {live && <ConfigNotices entry={entry} title={title} locale={locale} />}
    </div>
  );
}

/**
 * An entry's live notices: a spinner for work in progress, a strip for what needs attention,
 * quiet text for the rest, each one's details folded under it. Shared by the card's head and a
 * plugin page's status page.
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
