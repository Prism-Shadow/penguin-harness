/**
 * One settings group on its plugin's page, drawn as a status page (the card's form, switches and
 * Save stay plugin-config-card.tsx's; this is only how they are laid out there):
 *
 * 1. the status strip — the version element of the program the plugin runs beside itself, the
 *    summary pill, and the plugin's primary actions (every action the report does not place);
 *    with no summary and no version there is no strip: the actions sit on the Options rule, or,
 *    with no options, each on a row that names it;
 * 2. the checks — every precondition in one list of items, the one "check again" at its heading's
 *    other end (when the report has checks; otherwise it is one of the primary actions), a row's
 *    own action on its row and, where it names another page of the dialog (a sandbox backend's
 *    plugin page), a link to it, details folded under it;
 * 3. the group's notices, as the card draws them, for a plugin that has not moved to the report;
 * 4. the options: the switches and fields, those the group marks `security` under their own
 *    heading with a shield, the `advanced` ones in their fold; then what the card puts last
 *    (nested groups, Reset and Save).
 *
 * While the group's switch is off (as drafted) the page draws the switch alone: the status, the
 * checks and the notices concern the group in use. Every word a plugin sends comes in both
 * languages and is shown in the interface's; an action's description is its button's hint. A
 * state this page has no word for (a newer plugin's, read through an older server) shows the
 * plugin's own value and draws as not known. Whether an action asks before it runs is the
 * settings page's decision (plugins-section.tsx), not this layout's.
 */
import type { ReactNode } from "react";
import type {
  PluginConfigEntry,
  PluginConfigField,
  PluginStatusReport,
  PluginStatusSummary,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FieldGroup,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Progress,
  StatusDot,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleHelpIcon,
  MinusIcon,
  PackageIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { S, localizedText } from "@prismshadow/penguin-web/internal";
import type { Locale } from "@prismshadow/penguin-web/internal";
import { AdvancedFold } from "./advanced-fold";
import { ConfigNotices } from "./plugin-config-heading";
import { PagePart, StateMark } from "./plugin-config-parts";
import { useSettingsNavigation } from "./settings-navigation";
import { SettingRow } from "./settings-kit";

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
const CHECK_MARK: Readonly<Record<string, { icon: typeof CheckIcon; className: string }>> = {
  ok: { icon: CheckIcon, className: "text-success" },
  action: { icon: TriangleAlertIcon, className: "text-warning" },
  unknown: { icon: CircleHelpIcon, className: "text-muted-foreground" },
  na: { icon: MinusIcon, className: "text-muted-foreground" },
};

/**
 * The program the plugin runs beside itself, as an Item: its name with the version and build
 * target, its state in words, the action the state offers; while preparing, how far it has got;
 * one line of why, and a tool's own words folded.
 */
function InstalledVersion({
  name,
  version,
  platform,
  state,
  stateLabel,
  progress,
  text,
  details,
  detailsLabel,
  action,
}: {
  name: string;
  version?: string;
  platform?: string;
  state: string;
  stateLabel: string;
  progress?: number;
  text?: string;
  details?: string;
  detailsLabel: string;
  action?: ReactNode;
}) {
  const hasDetails = details !== undefined && details !== "";
  return (
    <Collapsible>
      <Item data-version-state={state} variant="outline" size="sm" className="flex-wrap">
        <ItemMedia variant="icon">
          <PackageIcon />
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle className="flex-wrap">
            {name}
            {version !== undefined && (
              <Badge variant="secondary" className="font-mono tabular-nums">
                {version}
              </Badge>
            )}
            {platform !== undefined && (
              <Badge variant="outline" className="font-mono text-muted-foreground">
                {platform}
              </Badge>
            )}
          </ItemTitle>
          <ItemDescription className="flex flex-col gap-1.5">
            <StateMark status={VERSION_STATUS[state] ?? "idle"} label={stateLabel} />
            {text !== undefined && text !== "" && <span className="break-words">{text}</span>}
          </ItemDescription>
          {state === "preparing" && (
            <Progress
              aria-label={text ?? stateLabel}
              value={progress === undefined ? null : progress * 100}
              className="mt-1 max-w-xs"
            />
          )}
        </ItemContent>
        {(hasDetails || action !== undefined) && (
          <ItemActions>
            {hasDetails && <DetailsTrigger label={detailsLabel} />}
            {action}
          </ItemActions>
        )}
      </Item>
      {hasDetails && <DetailsPanel>{details}</DetailsPanel>}
    </Collapsible>
  );
}

/** The "Details" toggle of a collapsible row; its full name may say what it is about. */
function DetailsTrigger({ label, name }: { label: string; name?: string }) {
  return (
    <CollapsibleTrigger
      render={
        <Button
          variant="ghost"
          size="sm"
          className="group"
          {...(name !== undefined ? { "aria-label": name } : {})}
        />
      }
    >
      {label}
      <ChevronDownIcon className="motion-chevron group-data-[panel-open]:rotate-180" />
    </CollapsibleTrigger>
  );
}

/** A tool's own words under a row, kept in the DOM while folded. */
function DetailsPanel({ children }: { children: ReactNode }) {
  return (
    <CollapsibleContent keepMounted>
      <pre className="mt-2 mb-1 overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
        {children}
      </pre>
    </CollapsibleContent>
  );
}

/**
 * One check as an Item: its mark (the state's word is its name and its tooltip), what is checked,
 * what was found; at its end the details toggle and the row's action; the details under it.
 */
function CheckRow({
  id,
  label,
  state,
  stateLabel,
  text,
  details,
  detailsLabel,
  detailsName,
  action,
}: {
  id: string;
  label: string;
  state: string;
  stateLabel: string;
  text?: string;
  details?: string;
  detailsLabel: string;
  detailsName: string;
  action?: ReactNode;
}) {
  const mark = CHECK_MARK[state] ?? CHECK_MARK.unknown!;
  const hasDetails = details !== undefined && details !== "";
  return (
    <Collapsible data-check={id} data-state={state}>
      <Item size="sm" className="flex-wrap px-0 sm:flex-nowrap">
        <ItemMedia>
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  role="img"
                  aria-label={stateLabel}
                  className={cn("flex [&_svg]:size-4", mark.className)}
                />
              }
            >
              <mark.icon />
            </TooltipTrigger>
            <TooltipContent>{stateLabel}</TooltipContent>
          </Tooltip>
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle>{label}</ItemTitle>
          {text !== undefined && text !== "" && <ItemDescription>{text}</ItemDescription>}
        </ItemContent>
        {(hasDetails || action !== undefined) && (
          <ItemActions className="max-sm:basis-full max-sm:ps-7">
            {hasDetails && <DetailsTrigger label={detailsLabel} name={detailsName} />}
            {action}
          </ItemActions>
        )}
      </Item>
      {hasDetails && <DetailsPanel>{details}</DetailsPanel>}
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

export function PluginGroupPage({
  entry,
  live,
  titled,
  drawn,
  control,
  disabled,
  onAction,
  locale,
  after,
}: {
  entry: PluginConfigEntry;
  /** The group is in use: its switch, as drafted, is on (or it has none). */
  live: boolean;
  /** The page holds more than one group: this one is headed by its own title. */
  titled: boolean;
  /** The fields drawn now, in declaration order (the switch alone while it is off). */
  drawn: ReadonlyArray<[string, PluginConfigField]>;
  /** One field's control, as the card draws it. */
  control: (name: string, field: PluginConfigField) => ReactNode;
  disabled: boolean;
  onAction: (action: string) => void;
  locale: Locale;
  /** What follows the options: nested groups, then Reset and Save. */
  after: ReactNode;
}) {
  const localized = (en: string | undefined, zh: string | undefined) =>
    en === undefined ? undefined : localizedText(locale, en, zh);
  const say = (en: string, zh: string | undefined) => localizedText(locale, en, zh);
  const title = localized(entry.configuration.title, entry.configuration.titleZh) ?? entry.name;
  const description = localized(entry.configuration.description, entry.configuration.descriptionZh);
  const report = live ? entry.report : undefined;
  const actions = live ? (entry.actions ?? []) : [];
  const placed = placedActions(report);
  const words = S.settings.pluginPage;
  const navigation = useSettingsNavigation();

  /**
   * An action's button. `sm` on a row's end or a heading's rule (the proxy page's Test, the
   * checks' recheck); `default` where it is a form column's control (settings-kit.tsx).
   */
  const button = (id: string | undefined, size: "sm" | "default" = "sm"): ReactNode => {
    const action = actions.find((a) => a.id === id);
    if (action === undefined) return undefined;
    const hint = localized(action.description, action.descriptionZh);
    const run = (
      <Button
        key={action.id}
        size={size}
        variant="outline"
        disabled={disabled}
        onClick={() => onAction(action.id)}
      >
        {say(action.title, action.titleZh)}
      </Button>
    );
    if (hint === undefined) return run;
    // What the action does, which its title does not say, on hover.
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
    if (run === undefined) return link;
    if (link === undefined) return run;
    return (
      <>
        {run}
        {link}
      </>
    );
  };

  const version = report?.version;
  const summary = report?.summary;
  const primary = actions.filter((a) => !placed.has(a.id));
  const checks = report?.checks ?? [];
  const basic = drawn.filter(([, f]) => f.advanced !== true && f.security !== true);
  const security = drawn.filter(([, f]) => f.advanced !== true && f.security === true);
  const advanced = drawn.filter(([, f]) => f.advanced === true);
  // A strip of actions alone (no summary, no version) would sit under the page's first row as a
  // section with no title. The actions go to the end of the Options rule instead, as the proxy
  // page's Test does; with no options, each takes a row of its own that names it.
  const strip = version !== undefined || summary !== undefined;
  const loose = strip ? [] : primary;

  return (
    <div data-plugin-config={entry.name} className="flex flex-col gap-6">
      {titled && <h3 className="text-sm font-medium">{title}</h3>}
      {strip && (
        // The status strip (the kit's status-page block): the summary as a badge with its dot,
        // the program the plugin runs, and the primary actions held to the top of the other end.
        <div className="flex flex-wrap items-start justify-between gap-4">
          {(summary !== undefined || version !== undefined) && (
            <div className="flex min-w-0 flex-1 basis-72 flex-col gap-3">
              {summary !== undefined && (
                <SummaryBadge
                  state={summary.state}
                  text={say(summary.text, summary.textZh)}
                  {...(summary.hint !== undefined
                    ? { hint: say(summary.hint, summary.hintZh) }
                    : {})}
                />
              )}
              {version !== undefined && (
                <InstalledVersion
                  name={version.name}
                  state={version.state}
                  stateLabel={wordFor(words.versionState, version.state)}
                  {...(version.version !== undefined ? { version: version.version } : {})}
                  {...(version.platform !== undefined ? { platform: version.platform } : {})}
                  {...(version.progress !== undefined ? { progress: version.progress } : {})}
                  {...(version.text !== undefined
                    ? { text: say(version.text, version.textZh) }
                    : {})}
                  {...(version.details !== undefined
                    ? { details: say(version.details, version.detailsZh) }
                    : {})}
                  detailsLabel={words.details}
                  action={button(version.action)}
                />
              )}
            </div>
          )}
          {primary.length > 0 && (
            <div className="flex flex-wrap gap-2">{primary.map((a) => button(a.id))}</div>
          )}
        </div>
      )}
      {checks.length > 0 && (
        <PagePart title={words.checks} actions={button(report?.recheck)}>
          <ItemGroup aria-label={words.checks}>
            {checks.map((check, i) => (
              <div key={check.id}>
                {i > 0 && <ItemSeparator />}
                <CheckRow
                  id={check.id}
                  label={say(check.label, check.labelZh)}
                  state={check.state}
                  stateLabel={wordFor(words.checkState, check.state)}
                  {...(check.text !== undefined ? { text: say(check.text, check.textZh) } : {})}
                  {...(check.details !== undefined
                    ? { details: say(check.details, check.detailsZh) }
                    : {})}
                  detailsLabel={words.details}
                  detailsName={words.detailsAbout(say(check.label, check.labelZh))}
                  action={rowEnd(check.action, check.page)}
                />
              </div>
            ))}
          </ItemGroup>
        </PagePart>
      )}
      {live && (entry.notices ?? []).length > 0 && (
        <div className="flex flex-col gap-2">
          <ConfigNotices entry={entry} title={title} locale={locale} />
        </div>
      )}
      {loose.length > 0 && basic.length === 0 && (
        <FieldGroup>
          {loose.map((a) => (
            <SettingRow
              key={a.id}
              label={say(a.title, a.titleZh)}
              description={localized(a.description, a.descriptionZh)}
              inline
            >
              <Button variant="outline" disabled={disabled} onClick={() => onAction(a.id)}>
                {say(a.title, a.titleZh)}
              </Button>
            </SettingRow>
          ))}
        </FieldGroup>
      )}
      {basic.length > 0 && (
        <PagePart
          title={words.options}
          info={description}
          {...(loose.length > 0 ? { actions: loose.map((a) => button(a.id)) } : {})}
        >
          <FieldGroup>{basic.map(([name, field]) => control(name, field))}</FieldGroup>
        </PagePart>
      )}
      {security.length > 0 && (
        <PagePart
          infoSubject={words.security}
          title={
            <>
              <ShieldCheckIcon aria-hidden className="size-4" />
              {words.security}
            </>
          }
        >
          <FieldGroup>{security.map(([name, field]) => control(name, field))}</FieldGroup>
        </PagePart>
      )}
      {advanced.length > 0 && (
        <AdvancedFold>{advanced.map(([name, field]) => control(name, field))}</AdvancedFold>
      )}
      {after}
    </div>
  );
}

/** The summary in words, on an outline badge whose dot carries the colour; its hint on hover. */
function SummaryBadge({
  state,
  text,
  hint,
}: {
  state: PluginStatusSummary["state"];
  text: string;
  hint?: string;
}) {
  const badge = (
    <Badge variant="outline" className="gap-1.5">
      <StatusDot status={SUMMARY_DOT[state] ?? "idle"} />
      {text}
    </Badge>
  );
  if (hint === undefined) return badge;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex w-fit" />}>{badge}</TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
