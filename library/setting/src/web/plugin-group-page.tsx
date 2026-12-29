/**
 * One settings group laid out on its plugin's page: a Status card (the summary with the plugin's
 * primary actions, and the program it runs beside itself), the checks, the notices, then the options
 * with the Security card, the Advanced fold and the nested groups. plugin-config-card.tsx holds the
 * form; while the group's switch is off the page draws the switch alone.
 *
 * A state this page has no word for, a newer plugin's, shows the plugin's own value and draws as not
 * known.
 */
import type { ReactNode, Ref } from "react";
import type {
  PluginConfigEntry,
  PluginConfigField,
  PluginStatusReport,
  PluginStatusSummary,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Badge,
  Button,
  CodeBlock,
  CodeBlockContent,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Progress,
  Status,
  StatusDot,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleHelpIcon,
  MinusIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { PackageIcon as PackageLineIcon, PlayIcon } from "kubai-icons-react/line";
import { ControlIcon, S } from "@prismshadow/penguin-web/internal";
import type { Locale } from "@prismshadow/penguin-web/internal";
import { AdvancedFold } from "./advanced-fold";
import { ConfigNotices } from "./plugin-config-heading";
import { pluginWords } from "./plugin-config-parts";
import { useSettingsNavigation } from "./settings-navigation";
import { SettingsCard, SettingsRow } from "./settings-kit";

/** The summary's dot: what the state means; the words part ready from work under way. */
const SUMMARY_DOT: Readonly<Record<PluginStatusSummary["state"], RunStatus>> = {
  ready: "success",
  attention: "warning",
  progress: "running",
  off: "idle",
  unknown: "idle",
};

/** The installed program's state as the kit's status; anything else draws as not known. */
const VERSION_STATUS: Readonly<Record<string, RunStatus>> = {
  installed: "success",
  preparing: "running",
  failed: "warning",
  missing: "idle",
  unsupported: "stopped",
};

/**
 * A check's mark by its state, each its own shape so the states part without colour (the kit's
 * system-check block); anything else draws as unknown.
 */
const CHECK_MARK: Readonly<Record<string, { status: RunStatus; glyph: typeof CheckIcon }>> = {
  ok: { status: "success", glyph: CheckIcon },
  action: { status: "warning", glyph: TriangleAlertIcon },
  unknown: { status: "idle", glyph: CircleHelpIcon },
  na: { status: "idle", glyph: MinusIcon },
};

/**
 * A row of what the group reports, with its details, in the tool's own words, folded under it.
 * `detailsName` says what they are about where several rows have some.
 */
function ReportRow({
  media,
  title,
  description,
  under,
  details,
  detailsName,
  action,
  className,
  ...marks
}: {
  media: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  under?: ReactNode;
  details: string | undefined;
  detailsName?: string;
  action: ReactNode;
  className?: string;
  "data-version-state"?: string;
  "data-check"?: string;
  "data-state"?: string;
}) {
  return (
    <Collapsible {...marks}>
      <Item size="sm" className={className}>
        <ItemMedia variant="icon">{media}</ItemMedia>
        <ItemContent className="min-w-0">
          {title}
          {description}
          {under}
        </ItemContent>
        {(details || action !== undefined) && (
          <ItemActions>
            {details && (
              <CollapsibleTrigger
                render={
                  <Button variant="ghost" size="sm" className="group" aria-label={detailsName} />
                }
              >
                {S.settings.pluginPage.details}
                <ChevronDownIcon className="motion-chevron group-data-[panel-open]:rotate-180" />
              </CollapsibleTrigger>
            )}
            {action}
          </ItemActions>
        )}
      </Item>
      {details && (
        <CollapsibleContent keepMounted>
          <CodeBlock className="mx-4 mb-3">
            <CodeBlockContent wrap className="text-muted-foreground">
              {details}
            </CodeBlockContent>
          </CodeBlock>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}

/** A state's word from `words`, else the state as sent (a value this build has no word for). */
const wordFor = (words: Readonly<Record<string, string>>, state: string): string =>
  Object.hasOwn(words, state) ? words[state]! : state;

/**
 * The actions a report places on its own elements; the rest are the page's primary actions. The
 * "check again" is placed only where it is drawn: at the checks' heading, so with no checks it
 * stays a primary action.
 */
export function placedActions(report: PluginStatusReport | undefined): Set<string> {
  const placed = new Set<string>();
  if (report === undefined) return placed;
  const checks = report.checks ?? [];
  if (report.version?.action !== undefined) placed.add(report.version.action);
  if (report.recheck !== undefined && checks.length > 0) placed.add(report.recheck);
  for (const check of checks) if (check.action !== undefined) placed.add(check.action);
  return placed;
}

export interface PluginGroupPageProps {
  /** The element that holds the group's fields: where a refused one is looked for. */
  ref?: Ref<HTMLDivElement>;
  entry: PluginConfigEntry;
  /** The group is in use: its switch, as drafted, is on (or it has none). */
  live: boolean;
  /** The page holds more than one group: this one is headed by its own title. */
  titled: boolean;
  /** False when the page is about this group's options alone, and says at its top what they are. */
  headed?: boolean;
  /** The fields drawn now, in declaration order (the switch alone while it is off). */
  drawn: ReadonlyArray<[string, PluginConfigField]>;
  /** One field's control, as the card draws it. */
  control: (name: string, field: PluginConfigField) => ReactNode;
  disabled: boolean;
  onAction: (action: string) => void;
  locale: Locale;
  /** The nested groups' cards, after the options. */
  nested: ReactNode;
  /** The group's Reset and Save (an inset card's footer), or nothing when it has nothing typed. */
  footer: ReactNode;
}

export function PluginGroupPage({
  ref,
  entry,
  live,
  titled,
  headed: withHeading = true,
  drawn,
  control,
  disabled,
  onAction,
  locale,
  nested,
  footer,
}: PluginGroupPageProps) {
  const say = pluginWords(locale);
  const title = say(entry.configuration.title, entry.configuration.titleZh) ?? entry.name;
  const description = say(entry.configuration.description, entry.configuration.descriptionZh);
  const report = live ? entry.report : undefined;
  const actions = live ? (entry.actions ?? []) : [];
  const placed = placedActions(report);
  const words = S.settings.pluginPage;
  const navigation = useSettingsNavigation();

  /** An action's button; what it does, which its title does not say, is on hover. */
  const button = (id: string | undefined): ReactNode => {
    const action = actions.find((a) => a.id === id);
    if (action === undefined) return undefined;
    const hint = say(action.description, action.descriptionZh);
    const run = (
      <Button
        key={action.id}
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => onAction(action.id)}
      >
        {say(action.title, action.titleZh)}
      </Button>
    );
    if (hint === undefined) return run;
    return (
      <Tooltip key={action.id}>
        <TooltipTrigger render={run} />
        <TooltipContent>{hint}</TooltipContent>
      </Tooltip>
    );
  };

  /** A check row's end: its action, then a link to the page it names when this viewer has it. */
  const rowEnd = (action: string | undefined, page: string | undefined): ReactNode => {
    const run = button(action);
    const link =
      page !== undefined && navigation?.has(page) === true ? (
        <Button key="page" size="sm" variant="link" onClick={() => navigation.open(page)}>
          {words.openPage}
        </Button>
      ) : undefined;
    return run === undefined || link === undefined ? (
      (run ?? link)
    ) : (
      <>
        {run}
        {link}
      </>
    );
  };

  const version = report?.version;
  const versionState = version && wordFor(words.versionState, version.state);
  const versionText = version && say(version.text, version.textZh);
  const summary = report?.summary;
  const primary = actions.filter((a) => !placed.has(a.id));
  const checks = report?.checks ?? [];
  const basic = drawn.filter(([, f]) => f.advanced !== true && f.security !== true);
  const security = drawn.filter(([, f]) => f.advanced !== true && f.security === true);
  const advanced = drawn.filter(([, f]) => f.advanced === true);
  // With no summary and no version there is no Status card: the actions go to the end of the
  // Options heading or, with no options, each to a row of its own that names it.
  const strip = version !== undefined || summary !== undefined;
  const loose = strip ? [] : primary;

  /** A heading with an action at its other end (the checks' recheck, the loose actions). */
  const headed = (text: string, end: ReactNode) =>
    end === undefined || end === null || (Array.isArray(end) && end.length === 0) ? (
      text
    ) : (
      <span className="flex flex-wrap items-center justify-between gap-2">
        {text}
        <span className="flex flex-wrap gap-2 font-normal">{end}</span>
      </span>
    );
  // The group's Reset and Save end its last card that is not folded away.
  const footerOn: "options" | "security" | "loose" | "none" =
    security.length > 0
      ? "security"
      : basic.length > 0
        ? "options"
        : loose.length > 0
          ? "loose"
          : "none";

  return (
    <div ref={ref} data-plugin-config={entry.name} className="flex flex-col gap-6">
      {titled && <h2 className="text-lg font-semibold">{title}</h2>}
      {strip && (
        <SettingsCard title={S.settingsPage.sections.status}>
          {summary !== undefined && (
            <SettingsRow
              tile={<StatusDot status={SUMMARY_DOT[summary.state] ?? "idle"} />}
              label={<span data-slot="plugin-summary">{say(summary.text, summary.textZh)}</span>}
              description={say(summary.hint, summary.hintZh)}
            >
              {primary.length > 0 ? primary.map((a) => button(a.id)) : undefined}
            </SettingsRow>
          )}
          {version !== undefined && (
            <ReportRow
              data-version-state={version.state}
              className="flex-wrap"
              media={<ControlIcon icon={PackageLineIcon} />}
              title={
                <ItemTitle className="flex-wrap font-normal">
                  {version.name}
                  {version.version !== undefined && (
                    <Badge variant="secondary" className="font-mono tabular-nums">
                      {version.version}
                    </Badge>
                  )}
                  {version.platform !== undefined && (
                    <Badge variant="outline" className="font-mono text-muted-foreground">
                      {version.platform}
                    </Badge>
                  )}
                </ItemTitle>
              }
              description={
                <ItemDescription className="flex flex-col gap-1.5">
                  <Status status={VERSION_STATUS[version.state] ?? "idle"} className="text-xs">
                    {versionState}
                  </Status>
                  {versionText && <span className="break-words">{versionText}</span>}
                </ItemDescription>
              }
              under={
                version.state === "preparing" && (
                  <Progress
                    aria-label={versionText ?? versionState}
                    value={version.progress === undefined ? null : version.progress * 100}
                    className="mt-1 max-w-xs"
                  />
                )
              }
              details={say(version.details, version.detailsZh)}
              action={
                summary === undefined && primary.length > 0 ? (
                  <>
                    {button(version.action)}
                    {primary.map((a) => button(a.id))}
                  </>
                ) : (
                  button(version.action)
                )
              }
            />
          )}
        </SettingsCard>
      )}
      {checks.length > 0 && (
        <SettingsCard title={headed(words.checks, button(report?.recheck))}>
          {checks.map((check) => {
            const label = say(check.label, check.labelZh);
            const text = say(check.text, check.textZh);
            const state = wordFor(words.checkState, check.state);
            return (
              <ReportRow
                key={check.id}
                data-check={check.id}
                data-state={check.state}
                media={
                  <Tooltip>
                    {/* An icon in a tile takes no pointer itself. */}
                    <TooltipTrigger render={<span className="flex" />}>
                      <StatusIcon
                        aria-label={state}
                        {...(CHECK_MARK[check.state] ?? CHECK_MARK.unknown!)}
                      />
                    </TooltipTrigger>
                    <TooltipContent>{state}</TooltipContent>
                  </Tooltip>
                }
                title={<ItemTitle className="font-normal">{label}</ItemTitle>}
                description={text && <ItemDescription>{text}</ItemDescription>}
                details={say(check.details, check.detailsZh)}
                detailsName={words.detailsAbout(label)}
                action={rowEnd(check.action, check.page)}
              />
            );
          })}
        </SettingsCard>
      )}
      {live && (entry.notices ?? []).length > 0 && (
        <div className="flex flex-col gap-2">
          <ConfigNotices entry={entry} title={title} locale={locale} />
        </div>
      )}
      {loose.length > 0 && basic.length === 0 && (
        <SettingsCard
          title={words.options}
          description={description}
          footer={footerOn === "loose" ? footer : undefined}
        >
          {loose.map((a) => (
            <SettingsRow
              key={a.id}
              icon={PlayIcon}
              label={say(a.title, a.titleZh)}
              description={say(a.description, a.descriptionZh)}
            >
              <Button
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() => onAction(a.id)}
              >
                {say(a.title, a.titleZh)}
              </Button>
            </SettingsRow>
          ))}
        </SettingsCard>
      )}
      {basic.length > 0 && (
        <SettingsCard
          {...((withHeading || loose.length > 0) && {
            title: headed(
              words.options,
              loose.length > 0 ? loose.map((a) => button(a.id)) : undefined,
            ),
            description,
          })}
          footer={footerOn === "options" ? footer : undefined}
        >
          {basic.map(([name, field]) => control(name, field))}
        </SettingsCard>
      )}
      {security.length > 0 && (
        <SettingsCard title={words.security} footer={footerOn === "security" ? footer : undefined}>
          {security.map(([name, field]) => control(name, field))}
        </SettingsCard>
      )}
      {advanced.length > 0 && (
        <AdvancedFold>
          <SettingsCard>{advanced.map(([name, field]) => control(name, field))}</SettingsCard>
        </AdvancedFold>
      )}
      {nested}
      {footerOn === "none" && footer}
    </div>
  );
}
