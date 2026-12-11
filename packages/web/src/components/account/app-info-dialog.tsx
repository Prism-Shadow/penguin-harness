/**
 * The App info dialog: the app's identity and links, its software update, the release notes of
 * every version, and the credits for the fonts and icons it ships. Opened from the account-menu
 * row and the version line's badge; mounted once by the app layout so it outlives the menu and
 * the page the badge sits on.
 *
 * One column of ruled sections in the standard dialog body, which scrolls as a whole (and docks
 * as a bottom sheet on a phone), so no scroller sits inside another:
 *
 * - Identity: the logo, the product name, the running version with its build date, and the two
 *   ways out — the homepage and the GitHub repository, each shown as the address it opens.
 * - Software Update, only where this session can update (see `updateModeFor`), for both backends
 *   (the server release, and the desktop shell's own updater in its window). It walks the flow
 *   the way an app updater does: a release offered with its notes and a confirmation before
 *   anything is fetched, a progress bar while it downloads (closing never cancels; the row keeps
 *   reporting and the outcome toasts), then "restart and update" once the release is ready.
 *   Opening the dialog checks nothing — the section shows what is already known, and its "check
 *   for updates" asks again. Failures show the backend's own text — the update command's output
 *   tail, the shell's updater message — and offer a retry; an install form that cannot update
 *   itself says why.
 * - What's new: the bundled release notes, newest first, the running version marked; only the
 *   newest shows, the earlier versions behind a fold that starts closed on every opening.
 * - Credits: the copyright line, then a fold holding the font and icon licences. The row that
 *   opens this dialog is in every session's menu, which is what keeps MiSans credited wherever
 *   the app runs.
 *
 * The flow and the actions live in `use-update-flow.ts`; this file only renders.
 */
import { useId, useState, type ReactNode } from "react";

import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Link,
  Progress,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { PenguinLogo } from "@prismshadow/penguin-ui";
import { FoldToggle } from "./fold-toggle";
import { PENGUIN_LOGO_URL } from "../../lib/brand-logo";
import { S } from "../../lib/strings";
import { stripAnsi } from "../../lib/strip-ansi";
import { toneInk } from "../../lib/tone";
import type { UpdateFlow, UpdateMode } from "../../lib/update-flow";
import {
  checkForUpdates,
  closeAppInfo,
  downloadUpdate,
  installUpdate,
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

export function AppInfoDialog() {
  useUpdateFlowOwner();
  const { mode, flow, modalOpen, currentVersion } = useUpdateFlow();
  return (
    <Dialog
      open={modalOpen}
      onOpenChange={(open) => {
        if (!open) closeAppInfo();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{S.appInfo.title}</DialogTitle>
        </DialogHeader>
        <AppInfoContent mode={mode} flow={flow} currentVersion={currentVersion} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * The dialog's body while it is open: it reads the locale and the build date, and owns both folds.
 * The dialog mounts it on every opening, so both folds start closed each time.
 */
function AppInfoContent({
  mode,
  flow,
  currentVersion,
}: {
  mode: UpdateMode;
  flow: UpdateFlow;
  currentVersion: string | null;
}) {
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

/**
 * The sections, top to bottom. Stateless, so a test can read the dialog from static markup. The
 * sections include the Tab ring the dialog's focus trap builds, which takes in every focusable
 * element in the panel, hidden or not.
 */
export function AppInfoBody(props: AppInfoBodyProps) {
  const { mode, flow, currentVersion } = props;
  return (
    <div className="space-y-6">
      <Identity currentVersion={currentVersion} buildDate={props.buildDate} locale={props.locale} />
      {mode !== "none" && (
        <Section>
          <SectionHeader>
            <SectionTitle render={<h3 />}>{S.update.title}</SectionTitle>
          </SectionHeader>
          <SectionContent>
            <UpdateStatus mode={mode} flow={flow} />
            <p className="mt-3 text-xs text-muted-foreground">{S.update.unresponsiveHint}</p>
          </SectionContent>
        </Section>
      )}
      <ReleaseNotesList
        currentVersion={currentVersion}
        locale={props.locale}
        expanded={props.notesExpanded}
        onToggle={props.onToggleNotes}
        panelId={props.notesPanelId}
      />
      <Credits
        expanded={props.licensesExpanded}
        onToggle={props.onToggleLicenses}
        panelId={props.licensesPanelId}
      />
    </div>
  );
}

/**
 * The logo, the name, the running version with its build date, and the two ways out: a muted
 * label, then the address it opens. Above the phone breakpoint the pairs sit beside the logo, in
 * two aligned columns. On a phone they move under it, across the full width, each label above its
 * address: the repository's address fits on that line whole, and beside its label it would break.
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
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3">
      <PenguinLogo
        src={PENGUIN_LOGO_URL}
        className="h-14 w-14 shrink-0 rounded-2xl sm:row-span-2"
      />
      <div className="min-w-0">
        <p className="text-lg font-semibold">{S.appName}</p>
        {currentVersion !== null && (
          <p className="text-sm text-muted-foreground">
            <VersionStamp version={currentVersion} buildDate={buildDate} locale={locale} />
          </p>
        )}
      </div>
      {/* Each pair's wrapper dissolves into the two-column grid above the phone breakpoint. */}
      <dl className="col-span-2 space-y-2 text-sm sm:col-span-1 sm:col-start-2 sm:grid sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-3 sm:gap-y-1 sm:space-y-0">
        <div className="sm:contents">
          <dt className="text-muted-foreground">{S.appInfo.homepage}</dt>
          <dd className="min-w-0">
            <AddressLink href={HOMEPAGE_URL} />
          </dd>
        </div>
        <div className="sm:contents">
          <dt className="text-muted-foreground">{S.appInfo.repository}</dt>
          <dd className="min-w-0">
            <AddressLink href={REPOSITORY_URL} />
          </dd>
        </div>
      </dl>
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
    case "checking":
      return <Line spinner>{S.update.checkingBody}</Line>;
    case "disabled":
      return (
        <>
          <p className="text-sm">{S.update.checkDisabled}</p>
          <ReleasesLink href={RELEASES_URL}>{S.update.openReleases}</ReleasesLink>
        </>
      );
    case "up-to-date":
      return <p className={`text-sm font-medium ${toneInk.success}`}>{S.update.upToDate}</p>;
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
          <p className={`text-sm font-medium ${toneInk.success}`}>{S.update.ready(flow.version)}</p>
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
        <Line spinner>
          {S.update.restarting}{" "}
          <span className="text-muted-foreground">
            {mode === "client" ? S.update.restartingBodyClient : S.update.restartingBodyRelease}
          </span>
        </Line>
      );
    case "error":
      return (
        <>
          <p className={`text-sm font-medium ${toneInk.danger}`}>
            {toldNode(flow.retry === "check" ? S.update.checkFailed : S.update.failed, {
              what: "an update failed",
              facts: [["Step", flow.retry === "check" ? "check" : "update"]],
              // The updater's own words and its output's tail, as the lines below show them.
              detail:
                [flow.message, flow.detail].filter((part) => part !== null).join("\n\n") || null,
            })}
          </p>
          {flow.message !== null && <p className="text-sm">{flow.message}</p>}
          {flow.detail !== null && <OutputTail text={flow.detail} />}
        </>
      );
    case "unsupported":
      return (
        <>
          <p className={`text-sm font-medium ${toneInk.attention}`}>
            {flow.reason.code === "dev"
              ? S.update.unsupportedDev
              : flow.reason.code === "linux-not-appimage"
                ? S.update.unsupportedNonAppImage
                : flow.reason.code === "not_launched_via_cli"
                  ? S.update.unsupportedNotViaCli
                  : S.update.unsupportedCli}
          </p>
          {flow.reason.code === "cli_refused" && flow.reason.detail !== "" && (
            <OutputTail text={flow.reason.detail} />
          )}
          <ReleasesLink href={RELEASES_URL}>{S.update.openReleases}</ReleasesLink>
        </>
      );
  }
}

/**
 * The section as one row: where the flow stands on the left, its one next step on the right —
 * check again, download, restart, or retry — or no button while something runs, the spinner or
 * progress bar saying what. A one-line state centres the button on its line; a taller one keeps
 * it beside the state's first line, so the rest of the body reads below. The button drops under
 * the text only when the row is too narrow to hold both. The dialog has no footer; closing is
 * its header's cross, which never cancels anything.
 */
function UpdateStatus({ mode, flow }: { mode: UpdateMode; flow: UpdateFlow }) {
  const step = nextStep(mode, flow);
  return (
    <div
      className={`flex flex-wrap justify-between gap-x-4 gap-y-3 ${isOneLine(flow) ? "items-center" : "items-baseline"}`}
    >
      <div className="min-w-0 grow basis-64 space-y-3">
        <Body mode={mode} flow={flow} />
      </div>
      {step !== null && <div className="ml-auto flex shrink-0">{step}</div>}
    </div>
  );
}

/** Whether a state's body is a single line of text, which its button sits level with. */
function isOneLine(flow: UpdateFlow): boolean {
  switch (flow.kind) {
    case "unknown":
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
          {S.update.restartNow}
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
    case "checking":
    case "downloading":
    case "restarting":
      return null;
  }
}

/**
 * The copyright line, then the font and icon licences behind a fold, so the dialog stays short
 * until someone wants pages of licence text. The fold is the WAI-ARIA disclosure: a real button
 * with `aria-expanded` and `aria-controls`, and its panel stays mounted (and `hidden`) while
 * folded, so `aria-controls` always resolves. The lists inside it render only while it is open.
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
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>{S.appInfo.credits}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <p className="text-sm text-muted-foreground">{S.appInfo.copyright}</p>
        <FoldToggle expanded={expanded} onToggle={onToggle} panelId={panelId} className="mt-3">
          {S.appInfo.licenses}
        </FoldToggle>
        <div id={panelId} hidden={!expanded} className="mt-4">
          {expanded && <CreditsList />}
        </div>
      </SectionContent>
    </Section>
  );
}

function Line({ spinner, children }: { spinner?: boolean; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm">
      {spinner && <Spinner aria-label={S.common.loading} />}
      <span>{children}</span>
    </p>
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
    <pre className="max-h-56 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
      {stripAnsi(text)}
    </pre>
  );
}
