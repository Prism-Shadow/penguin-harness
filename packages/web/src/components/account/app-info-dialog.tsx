/**
 * The App info dialog: the app's identity and links, its software update, the release notes of
 * every version, and the credits for the fonts and icons it ships. Opened from the account-menu
 * row, and at the release notes from the one-time notice after an update; mounted once by the app
 * layout so it outlives the menu that opens it.
 *
 * Composition: `Dialog` > `DialogHeader` (the title) > an identity `Item` (the logo as its media,
 * the name and the version) and a `DescriptionList` of the two addresses, then kit `Section`s, the
 * body scrolling as a whole so no scroller sits inside another:
 *
 * - Identity: the logo, the product name, the running version with its build date, and the two
 *   ways out — the homepage and the GitHub repository, each shown as the address it opens.
 * - Software Update, in every session, for both backends (see `updateModeFor`): the server
 *   release, and the desktop shell's own updater in its window. It walks the flow
 *   the way an app updater does: a release offered with its notes and a confirmation before
 *   anything is fetched, a progress bar while it downloads (closing never cancels; the update
 *   button beside the account keeps reporting), then the restart step once the release is ready.
 *   Opening the dialog checks nothing — the section shows what is already known, and its "check
 *   for updates" asks again. Failures show the backend's own text — the update command's output
 *   tail, the shell's updater message — and offer a retry; an install form that cannot update
 *   itself says why.
 * - What's new: the bundled release notes, newest first, the running version marked; only the
 *   newest shows, the earlier versions behind a fold that starts closed on every opening.
 *   Where it stands is a kit `Status` (an icon and a word) and its one next step the row's action.
 * - Credits: the copyright line, then a fold holding the font and icon licences. The row that
 *   opens this dialog is in every session's menu, which is what keeps MiSans credited wherever
 *   the app runs.
 *
 * The flow and the actions live in `use-update-flow.ts`; this file only renders.
 */
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";

import {
  Button,
  CodeBlock,
  CodeBlockContent,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Fold,
  FoldContent,
  FoldTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Link,
  Progress,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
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
import type { AppInfoSection } from "../../lib/use-update-flow";
import {
  checkForUpdates,
  closeAppInfo,
  desktopLinkRetrying,
  downloadUpdate,
  installUpdate,
  retryDesktopLink,
  useAboutOpen,
  useUpdateFlow,
  useUpdateFlowOwner,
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
 * Settings › About: what the App info dialog held — the app and its version, the update flow,
 * the release notes and the credits — as the page's body. While it is on screen the update
 * outcomes render here rather than toasting.
 */
export function AppInfoPanel() {
  useAboutOpen();
  const { mode, flow, currentVersion } = useUpdateFlow();
  return <AppInfoContent mode={mode} flow={flow} currentVersion={currentVersion} section="top" />;
}

export function AppInfoDialog() {
  useUpdateFlowOwner();
  const { mode, flow, modalOpen, appInfoSection, currentVersion } = useUpdateFlow();
  return (
    <Dialog
      open={modalOpen}
      onOpenChange={(open) => {
        if (!open) closeAppInfo();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{S.appInfo.title}</DialogTitle>
        </DialogHeader>
        <AppInfoContent
          mode={mode}
          flow={flow}
          currentVersion={currentVersion}
          section={appInfoSection}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * The dialog's body while it is open: it reads the locale and the build date, and owns both folds.
 * The dialog mounts it on every opening, so both folds start closed each time, and an opening at
 * the release notes scrolls them into view once.
 */
function AppInfoContent({
  mode,
  flow,
  currentVersion,
  section,
}: {
  mode: UpdateMode;
  flow: UpdateFlow;
  currentVersion: string | null;
  section: AppInfoSection;
}) {
  const notesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The dialog remounts this body on every opening, so this runs once per opening.
    if (section === "notes") notesRef.current?.scrollIntoView({ block: "start" });
  }, [section]);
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
      notesRef={notesRef}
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
  /** The release notes' wrapper, for an opening that scrolls to them. */
  notesRef?: Ref<HTMLDivElement>;
}

/**
 * The sections, top to bottom. Stateless, so a test can read the dialog from static markup. The
 * sections include the Tab ring the dialog's focus trap builds, which takes in every focusable
 * element in the panel, hidden or not.
 */
export function AppInfoBody(props: AppInfoBodyProps) {
  const { mode, flow, currentVersion } = props;
  return (
    <div className="flex flex-col gap-6">
      <div data-settings-anchor="version">
        <Identity
          currentVersion={currentVersion}
          buildDate={props.buildDate}
          locale={props.locale}
        />
      </div>
      <Section data-settings-anchor="updates">
        <SectionHeader>
          <SectionTitle render={<h3 />}>{S.update.title}</SectionTitle>
        </SectionHeader>
        <SectionContent>
          <UpdateStatus mode={mode} flow={flow} />
          <p className="mt-2 text-xs text-muted-foreground">{S.update.unresponsiveHint}</p>
        </SectionContent>
      </Section>
      <div ref={props.notesRef} data-settings-anchor="release-notes" className="scroll-mt-4">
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
    </div>
  );
}

/**
 * Who the app is: an `Item` with the logo as its media, the name and the running version with its
 * build date; under it a `DescriptionList` of the two ways out, the homepage and the repository,
 * each shown as the address it opens (on a phone each label sits above its address, so the
 * repository's address fits on its line whole).
 */
function Identity({
  currentVersion,
  buildDate,
  locale,
}: {
  currentVersion: string | null;
  buildDate: string | null;
  locale: "zh" | "en";
}) {
  return (
    <div className="flex flex-col gap-3">
      <Item className="p-0">
        <ItemMedia>
          <PenguinLogo src={PENGUIN_LOGO_URL} className="size-12 rounded-xl" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="text-base">{S.appName}</ItemTitle>
          {currentVersion !== null && (
            <ItemDescription>
              <VersionStamp version={currentVersion} buildDate={buildDate} locale={locale} />
            </ItemDescription>
          )}
        </ItemContent>
      </Item>
      <DescriptionList size="sm" className="max-sm:grid-cols-1">
        <DescriptionListItem>
          <DescriptionListTerm>{S.appInfo.homepage}</DescriptionListTerm>
          <DescriptionListDetails>
            <AddressLink href={HOMEPAGE_URL} />
          </DescriptionListDetails>
        </DescriptionListItem>
        <DescriptionListItem>
          <DescriptionListTerm>{S.appInfo.repository}</DescriptionListTerm>
          <DescriptionListDetails>
            <AddressLink href={REPOSITORY_URL} />
          </DescriptionListDetails>
        </DescriptionListItem>
      </DescriptionList>
    </div>
  );
}

/**
 * A link out of the app that shows the address it opens, without the scheme. The kit's `Link
 * external` draws it: a new tab isolated from this one, and the external-link glyph after the
 * text. Because that glyph is decorative, the accessible name also says the link opens in a new tab.
 */
function AddressLink({ href }: { href: string }) {
  return (
    <Link href={href} external variant="standalone">
      {href.replace(/^https:\/\//, "").replace(/\/$/, "")}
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

/**
 * The section as one `Item`: where the flow stands, its one next step as the item's action —
 * check again, download, restart, or retry — or no button while something runs, the status or
 * the progress bar saying what. The action drops under the text only when the row is too narrow
 * to hold both. The dialog has no footer; closing is its header's cross, which never cancels
 * anything.
 */
function UpdateStatus({ mode, flow }: { mode: UpdateMode; flow: UpdateFlow }) {
  const step = nextStep(mode, flow);
  return (
    <Item
      variant="outline"
      className={`flex-wrap ${isOneLine(flow) ? "items-center" : "items-start"}`}
    >
      <ItemContent className="min-w-0 basis-64 gap-2">
        <Body mode={mode} flow={flow} />
      </ItemContent>
      {step !== null && <ItemActions className="ms-auto">{step}</ItemActions>}
    </Item>
  );
}

/** Whether a state's body is a single line of text, which its button sits level with. */
function isOneLine(flow: UpdateFlow): boolean {
  switch (flow.kind) {
    case "unknown":
    case "unlinked":
    case "checking":
    case "up-to-date":
    case "restarting":
      return true;
    case "error":
      return flow.message === null && flow.detail === null;
    default:
      return false;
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
 * The copyright line, then the font and icon licences behind the kit's `Fold`, so the dialog stays
 * short until someone wants pages of licence text. Its panel stays mounted (`keepMounted`, hidden)
 * while folded, so `aria-controls` always resolves. The lists inside it render only while it is open.
 * The dialog's focus trap takes in every focusable element in the panel, hidden or not, so a
 * link folded away would be a Tab stop that cannot take focus, and Tab would stall on it.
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
    <Section data-settings-anchor="licenses">
      <SectionHeader>
        <SectionTitle render={<h3 />}>{S.appInfo.credits}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <p className="text-sm text-muted-foreground">{S.appInfo.copyright}</p>
        <Fold open={expanded} onOpenChange={() => onToggle()} className="mt-3">
          <FoldTrigger>{S.appInfo.licenses}</FoldTrigger>
          <FoldContent keepMounted id={panelId} className="mt-4">
            {expanded && <CreditsList />}
          </FoldContent>
        </Fold>
      </SectionContent>
    </Section>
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
