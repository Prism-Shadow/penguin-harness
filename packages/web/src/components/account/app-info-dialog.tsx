/**
 * Settings › General: the app's identity, its software update, its links, the release notes of every
 * version, and the credits for the fonts and icons it ships, as the Settings route's sections (the
 * kit's InsetGroup: a heading over a card of rows, each an icon tile, a name and its control). It
 * absorbed the App info dialog and the update dialog, which nothing opens any more: the account
 * menu's App info row, the post-update notice and the update button all open this page
 * (use-update-flow.ts), at its top, its release notes or its update card.
 *
 * - Software Update: a card with the logo, the product name and the running version with its build
 *   date, and under it one for the update (two, as the rows of one list have one kind of icon), in
 *   every session and for both backends (see `updateModeFor`): the server release, and the desktop
 *   shell's own updater in its window. It walks the flow the way an app updater does: a release
 *   offered with its notes and a confirmation before anything is fetched, a progress bar while it
 *   downloads (leaving the page never cancels; the update button beside the account keeps
 *   reporting), then the restart step once the release is ready. Opening the page checks nothing:
 *   the card shows what is already known, and "check for updates" asks again. Failures show the
 *   backend's own text and offer a retry; an install form that cannot update itself says why.
 * - Links: the homepage and the GitHub repository, each a row showing the address it opens.
 * - What's new: the bundled release notes, newest first, the running version marked; the earlier
 *   versions behind a fold that starts closed.
 * - Credits: the copyright line, then the font and icon licences behind a fold.
 *
 * The flow and the actions live in `use-update-flow.ts`; this file only renders.
 */
import { Fragment, useId, useState, type ReactNode } from "react";

import {
  Button,
  CodeBlock,
  CodeBlockContent,
  Fold,
  FoldContent,
  FoldTrigger,
  InsetGroup,
  InsetGroupContent,
  InsetGroupFootnote,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Link,
  Progress,
  Spinner,
  Status,
  StatusIcon,
  StatusLabel,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { PenguinLogo } from "@prismshadow/penguin-ui";
import { PENGUIN_LOGO_URL } from "../../lib/brand-logo";
import { S } from "../../lib/strings";
import { stripAnsi } from "../../lib/strip-ansi";
import type { UpdateFlow, UpdateMode } from "../../lib/update-flow";
import type { KubaiIconComponent } from "kubai-icons-react";
import { CodeIcon, GlobeIcon, RotateCwIcon, ScaleIcon } from "kubai-icons-react/line";
import { ControlIcon } from "../../web-app/sidebar/nav-icon";
import {
  checkForUpdates,
  desktopLinkRetrying,
  downloadUpdate,
  installUpdate,
  retryDesktopLink,
  useAboutOpen,
  useUpdateFlow,
} from "../../lib/use-update-flow";
import { useVersionInfo } from "../../lib/use-version-info";
import { useLocale } from "../../state/locale";
import { CreditsList } from "./credits-list";
import { ReleaseNotesList } from "./release-notes-list";
import { VersionStamp } from "./version-stamp";
import { toldNode } from "../../lib/failure";

const HOMEPAGE_URL = "https://penguin.ooo/";
const REPOSITORY_URL = "https://github.com/Prism-Shadow/penguin-harness";
const RELEASES_URL = "https://github.com/Prism-Shadow/penguin-harness/releases";

/**
 * Settings › General's body. While it is on screen the update outcomes render here rather than
 * toasting. It reads the locale and the build date, and owns both folds, which start closed each
 * time the page is entered.
 */
export function AppInfoPanel() {
  useAboutOpen();
  const { mode, flow, currentVersion } = useUpdateFlow();
  const { locale } = useLocale();
  const { version } = useVersionInfo(false);
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [licensesExpanded, setLicensesExpanded] = useState(false);
  const notesPanelId = useId();
  const licensesPanelId = useId();
  // The stamped date is the server's build's: shown only beside that same version (the shell's
  // window names its own, which is the same build in every install).
  const buildDate =
    version !== null && version.version === currentVersion ? version.buildDate : null;
  return (
    <AppInfoBody
      mode={mode}
      flow={flow}
      currentVersion={currentVersion}
      buildDate={buildDate}
      locale={locale}
      notesExpanded={notesExpanded}
      onToggleNotes={() => setNotesExpanded((v) => !v)}
      notesPanelId={notesPanelId}
      licensesExpanded={licensesExpanded}
      onToggleLicenses={() => setLicensesExpanded((v) => !v)}
      licensesPanelId={licensesPanelId}
    />
  );
}

export interface AppInfoBodyProps {
  mode: UpdateMode;
  flow: UpdateFlow;
  currentVersion: string | null;
  /** The running build's stamped date, or null when there is none to show. */
  buildDate: string | null;
  locale: "zh" | "en";
  notesExpanded: boolean;
  onToggleNotes: () => void;
  notesPanelId: string;
  licensesExpanded: boolean;
  onToggleLicenses: () => void;
  licensesPanelId: string;
}

/** A row that an address names is ringed for a moment, inside the card. */
const LIT_ROW =
  "scroll-mt-6 data-highlight:ring-2 data-highlight:ring-ring data-highlight:ring-inset";

/** A row's icon in its soft tile. */
function RowIcon({ icon }: { icon: KubaiIconComponent }) {
  return (
    <ItemMedia variant="icon">
      <ControlIcon icon={icon} />
    </ItemMedia>
  );
}

/**
 * The sections, top to bottom. Stateless, so a test can read the page from static markup. A
 * folded panel's links stay out of the Tab order until it opens (its lists render only open).
 */
export function AppInfoBody(props: AppInfoBodyProps) {
  const { mode, flow, currentVersion } = props;
  const step = nextStep(mode, flow);
  return (
    <>
      <InsetGroup>
        <InsetGroupLabel>{S.update.title}</InsetGroupLabel>
        <InsetGroupContent>
          <Item size="sm" data-settings-anchor="version" className={LIT_ROW}>
            <ItemMedia>
              <PenguinLogo src={PENGUIN_LOGO_URL} className="size-8 rounded-lg" />
            </ItemMedia>
            <ItemContent>
              <ItemTitle className="text-base @max-xs:text-sm">{S.appName}</ItemTitle>
              {currentVersion !== null && (
                <ItemDescription>
                  <VersionStamp
                    version={currentVersion}
                    buildDate={props.buildDate}
                    locale={props.locale}
                  />
                </ItemDescription>
              )}
            </ItemContent>
          </Item>
          <Item size="sm" data-settings-anchor="updates" className={LIT_ROW}>
            <RowIcon icon={RotateCwIcon} />
            <ItemContent className="gap-1.5">
              <Body mode={mode} flow={flow} />
            </ItemContent>
            {step !== null && <ItemActions>{step}</ItemActions>}
          </Item>
        </InsetGroupContent>
        <InsetGroupFootnote>{S.update.unresponsiveHint}</InsetGroupFootnote>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupLabel>{S.settingsPage.sections.links}</InsetGroupLabel>
        <InsetGroupContent data-settings-anchor="links">
          <LinkRow icon={GlobeIcon} label={S.appInfo.homepage} href={HOMEPAGE_URL} />
          <LinkRow icon={CodeIcon} label={S.appInfo.repository} href={REPOSITORY_URL} />
        </InsetGroupContent>
      </InsetGroup>
      <div data-settings-anchor="release-notes" className="scroll-mt-6">
        <ReleaseNotesList
          currentVersion={currentVersion}
          locale={props.locale}
          expanded={props.notesExpanded}
          onToggle={props.onToggleNotes}
          panelId={props.notesPanelId}
        />
      </div>
      <Credits
        expanded={props.licensesExpanded}
        onToggle={props.onToggleLicenses}
        panelId={props.licensesPanelId}
      />
    </>
  );
}

/** A row's name, which wraps into even lines rather than ending in an ellipsis. */
function RowName({ children }: { children: ReactNode }) {
  return (
    <ItemTitle className="font-normal">
      <span className="min-w-0 text-balance">{children}</span>
    </ItemTitle>
  );
}

/** A way out of the app: its name, and the address it opens as the row's link. */
function LinkRow({ icon, label, href }: { icon: KubaiIconComponent; label: string; href: string }) {
  return (
    <Item size="sm">
      <RowIcon icon={icon} />
      <ItemContent>
        <RowName>{label}</RowName>
      </ItemContent>
      <ItemActions>
        <AddressLink href={href} />
      </ItemActions>
    </Item>
  );
}

/**
 * A link out of the app that shows the address it opens, without the scheme. The kit's `Link
 * external` draws it: a new tab isolated from this one, and the external-link glyph after the
 * text. Because that glyph is decorative, the accessible name also says the link opens in a new tab.
 * An address too long for the line breaks after a slash, never inside a name.
 */
function AddressLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      external
      // On a phone the arrow may hang past the line rather than take one of its own.
      className="no-underline hover:underline @max-2xs:[&>svg]:-me-5"
    >
      {href
        .replace(/^https:\/\//, "")
        .replace(/\/$/, "")
        .split(/(?<=\/)/)
        .map((part) => (
          <Fragment key={part}>
            <span className="whitespace-nowrap">{part}</span>
            <wbr />
          </Fragment>
        ))}
      <span className="sr-only"> · {S.appInfo.opensInNewTab}</span>
    </Link>
  );
}

function Body({ mode, flow }: { mode: UpdateMode; flow: UpdateFlow }): ReactNode {
  switch (flow.kind) {
    case "unknown":
      return <p className="text-sm text-muted-foreground">{S.update.notChecked}</p>;
    case "unlinked": {
      // One notice line: the fact, then Retry as a link — there is nothing to check until the app
      // links.
      const retrying = desktopLinkRetrying();
      return (
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
          <span>{S.update.unlinked}</span>
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0"
            disabled={retrying}
            aria-busy={retrying || undefined}
            onClick={retryDesktopLink}
          >
            {retrying && <Spinner />}
            {retrying ? S.common.loading : S.update.retry}
          </Button>
        </p>
      );
    }
    case "checking":
      return <StatusLine status="running">{S.update.checkingBody}</StatusLine>;
    case "disabled":
      return (
        <>
          <p className="text-sm">{S.update.checkDisabled}</p>
          <ReleasesLink href={RELEASES_URL}>{S.update.openReleases}</ReleasesLink>
        </>
      );
    case "up-to-date":
      return <StatusLine status="success">{S.update.upToDate}</StatusLine>;
    case "available":
      return (
        <>
          <p className="text-sm font-medium">{S.update.newVersion(flow.version)}</p>
          {flow.releaseUrl !== null && (
            <ReleasesLink href={flow.releaseUrl}>{S.update.releaseNotes}</ReleasesLink>
          )}
          <p className="text-sm text-muted-foreground">
            {!flow.canInstall
              ? S.update.adminOnly
              : mode === "client"
                ? S.update.availableBodyClient
                : S.update.availableBodyRelease}
          </p>
        </>
      );
    case "downloading":
      return (
        <>
          <p className="text-sm font-medium">{S.update.downloading(flow.version)}</p>
          <Progress aria-label={S.update.downloadProgress} value={flow.percent} />
          <p className="text-xs text-muted-foreground">
            {flow.percent !== null
              ? `${flow.percent}%`
              : flow.phase === "installing"
                ? S.update.phaseInstalling
                : flow.phase === "downloading"
                  ? S.update.phaseDownloading
                  : S.update.phaseResolving}
          </p>
        </>
      );
    case "ready":
      return (
        <>
          <StatusLine status="success">{S.update.ready(flow.version)}</StatusLine>
          <p className="text-sm text-muted-foreground">
            {mode === "client"
              ? flow.restart === "manual"
                ? S.update.readyBodyManualClient
                : S.update.readyBodyClient
              : flow.restart === "manual"
                ? S.update.readyBodyManual
                : S.update.readyBodyRelease}
          </p>
        </>
      );
    case "restarting":
      return (
        <>
          <StatusLine status="running">{S.update.restarting}</StatusLine>
          <p className="text-sm text-muted-foreground">
            {mode === "client" ? S.update.restartingBodyClient : S.update.restartingBodyRelease}
          </p>
        </>
      );
    case "error":
      return (
        <>
          <StatusLine status="error">
            {toldNode(flow.retry === "check" ? S.update.checkFailed : S.update.failed, {
              what: "an update failed",
              facts: [["Step", flow.retry === "check" ? "check" : "update"]],
              // The updater's own words and its output's tail, as the lines below show them.
              detail:
                [flow.message, flow.detail].filter((part) => part !== null).join("\n\n") || null,
            })}
          </StatusLine>
          {flow.message !== null && <p className="text-sm">{flow.message}</p>}
          {flow.detail !== null && <OutputTail text={flow.detail} />}
        </>
      );
    case "unsupported":
      return (
        <>
          <StatusLine status="warning">
            {flow.reason.code === "dev"
              ? S.update.unsupportedDev
              : flow.reason.code === "linux-not-appimage"
                ? S.update.unsupportedNonAppImage
                : flow.reason.code === "not_launched_via_cli"
                  ? S.update.unsupportedNotViaCli
                  : S.update.unsupportedCli}
          </StatusLine>
          {flow.reason.code === "cli_refused" && flow.reason.detail !== "" && (
            <OutputTail text={flow.reason.detail} />
          )}
          <ReleasesLink href={RELEASES_URL}>{S.update.openReleases}</ReleasesLink>
        </>
      );
  }
}

function nextStep(mode: UpdateMode, flow: UpdateFlow): ReactNode {
  const check = (
    <Button size="sm" variant="outline" onClick={() => void checkForUpdates()}>
      {S.update.checkNow}
    </Button>
  );
  switch (flow.kind) {
    case "unknown":
    case "up-to-date":
      return check;
    case "disabled":
      // Checks are off on the server, and a forced check answers the same: the body's Releases
      // link is the way to look.
      return null;
    case "available":
      // A non-admin on a server reads the offer; the body says the update is an admin's.
      return flow.canInstall ? (
        <Button size="sm" onClick={() => void downloadUpdate()}>
          {S.update.downloadAndInstall}
        </Button>
      ) : null;
    case "ready":
      // A server's manual restart is the user's, in a terminal; the body says how. The shell can
      // always be asked again — a restart it did not make leaves the button for another try.
      return flow.restart === "auto" || mode === "client" ? (
        <Button size="sm" onClick={() => void installUpdate()}>
          {mode === "client" ? S.update.installAndRestart : S.update.restartNow}
        </Button>
      ) : null;
    case "error":
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => void (flow.retry === "check" ? checkForUpdates() : downloadUpdate())}
        >
          {S.update.retry}
        </Button>
      );
    case "unsupported":
      // A server refusal is a fact about the install; the check can still run again. The
      // shell's refusal (a dev run, a package-managed Linux install) is the same whatever a
      // check would say.
      return mode === "release" ? check : null;
    case "unlinked":
    case "checking":
    case "downloading":
    case "restarting":
      return null;
  }
}

/**
 * The copyright line, then the font and icon licences behind the kit's `Fold`, so the page stays
 * short until someone wants pages of licence text. Its panel stays mounted (`keepMounted`, hidden)
 * while folded, so `aria-controls` always resolves; the lists inside it render only while it is
 * open, so a link folded away is never a Tab stop.
 */
function Credits({
  expanded,
  onToggle,
  panelId,
}: {
  expanded: boolean;
  onToggle: () => void;
  panelId: string;
}) {
  return (
    <InsetGroup>
      <InsetGroupLabel>{S.appInfo.credits}</InsetGroupLabel>
      <InsetGroupContent data-settings-anchor="licenses">
        <Fold open={expanded} onOpenChange={() => onToggle()}>
          <Item size="sm">
            <RowIcon icon={ScaleIcon} />
            <ItemContent>
              <RowName>{S.appInfo.copyright}</RowName>
            </ItemContent>
            <ItemActions>
              <FoldTrigger className="-me-2.75">{S.appInfo.licenses}</FoldTrigger>
            </ItemActions>
          </Item>
          <FoldContent keepMounted id={panelId} className="px-4 pb-4">
            {expanded && <CreditsList />}
          </FoldContent>
        </Fold>
      </InsetGroupContent>
    </InsetGroup>
  );
}

/**
 * Where the flow stands: the kit's `Status`, its icon carrying the colour and its words wrapping
 * rather than cut, since a refusal can run to a sentence.
 */
function StatusLine({ status, children }: { status: RunStatus; children: ReactNode }) {
  return (
    <Status status={status} className="items-start gap-2 text-sm">
      <StatusIcon className="mt-0.5" />
      <StatusLabel className="font-medium whitespace-normal">{children}</StatusLabel>
    </Status>
  );
}

function ReleasesLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <p>
      <Link href={href} external variant="standalone" className="text-sm">
        {children}
      </Link>
    </p>
  );
}

/** The update command's output tail (may carry ANSI colour when the server env forces it). */
function OutputTail({ text }: { text: string }) {
  return (
    <CodeBlock size="sm">
      <CodeBlockContent wrap className="max-h-56">
        {stripAnsi(text)}
      </CodeBlockContent>
    </CodeBlock>
  );
}
