/**
 * One settings group on its plugin's page, drawn as the Settings route's sections (the card's
 * form, switches and Save stay plugin-config-card.tsx's; this is only how they are laid out):
 *
 * 1. Status — a card of the summary (its dot in the row's tile, the plugin's primary actions —
 *    every action the report does not place — at its end) and the version element of the program
 *    the plugin runs beside itself; with no summary and no version there is no Status card: the
 *    actions sit at the Options heading's end, or, with no options, each on a row that names it;
 * 2. Checks — every precondition a row of one card, the one "check again" at its heading's other
 *    end (when the report has checks; otherwise it is one of the primary actions), a row's own
 *    action on its row and, where it names another page (a sandbox backend's plugin page), a link
 *    to it, details folded under it;
 * 3. the group's notices, as the card draws them, for a plugin that has not moved to the report;
 * 4. Options — the switches and fields as rows, what the group is under its heading; those the
 *    group marks `security` in a Security card, the `advanced` ones in a card in their fold; then
 *    the nested groups' cards, each with a Reset and a Save of its own. The group's are the footer
 *    of its last card outside the fold, else they follow everything.
 *
 * While the group's switch is off (as drafted) the page draws the switch alone: the status, the
 * checks and the notices concern the group in use. Every word a plugin sends comes in both
 * languages and is shown in the interface's; an action's description is its button's hint. A
 * state this page has no word for (a newer plugin's, read through an older server) shows the
 * plugin's own value and draws as not known. Whether an action asks before it runs is the
 * settings page's decision (plugins-section.tsx), not this layout's.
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
  TriangleAlertIcon,
} from "lucide-react";
import { PackageIcon as PackageLineIcon, PlayIcon } from "kubai-icons-react/line";
import { ControlIcon, S, localizedText } from "@prismshadow/penguin-web/internal";
import type { Locale } from "@prismshadow/penguin-web/internal";
import { AdvancedFold } from "./advanced-fold";
import { ConfigNotices } from "./plugin-config-heading";
import { StateMark } from "./plugin-config-parts";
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
      <Item data-version-state={state} size="sm" className="flex-wrap">
        <ItemMedia variant="icon">
          <ControlIcon icon={PackageLineIcon} />
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle className="flex-wrap font-normal">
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
      <pre className="mx-4 mb-3 overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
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
      <Item size="sm">
        <ItemMedia variant="icon">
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
          <ItemTitle className="font-normal">{label}</ItemTitle>
          {text !== undefined && text !== "" && <ItemDescription>{text}</ItemDescription>}
        </ItemContent>
        {(hasDetails || action !== undefined) && (
          <ItemActions>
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
              media={
                <span className="flex size-8 items-center justify-center rounded-md bg-muted">
                  <StatusDot status={SUMMARY_DOT[summary.state] ?? "idle"} />
                </span>
              }
              label={<SummaryText text={say(summary.text, summary.textZh)} />}
              description={
                summary.hint !== undefined ? say(summary.hint, summary.hintZh) : undefined
              }
            >
              {primary.length > 0 ? primary.map((a) => button(a.id)) : undefined}
            </SettingsRow>
          )}
          {version !== undefined && (
            <InstalledVersion
              name={version.name}
              state={version.state}
              stateLabel={wordFor(words.versionState, version.state)}
              {...(version.version !== undefined ? { version: version.version } : {})}
              {...(version.platform !== undefined ? { platform: version.platform } : {})}
              {...(version.progress !== undefined ? { progress: version.progress } : {})}
              {...(version.text !== undefined ? { text: say(version.text, version.textZh) } : {})}
              {...(version.details !== undefined
                ? { details: say(version.details, version.detailsZh) }
                : {})}
              detailsLabel={words.details}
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
          {checks.map((check) => (
            <CheckRow
              key={check.id}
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
          ))}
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
              description={localized(a.description, a.descriptionZh)}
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

/** The summary's words as the row's name. */
function SummaryText({ text }: { text: string }) {
  return <span data-slot="plugin-summary">{text}</span>;
}
