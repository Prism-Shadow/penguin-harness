/**
 * Server-wide plugin imports: an Agent reviews any source, while npm, repository links and package
 * files (a zip, or a `.tgz` as npm packs it) can be installed directly. Each tab keeps its own
 * draft; leaving asks before losing typed input, and an install in flight holds the dialog open.
 * Examples only fill the source; the folded prompt becomes a new chat draft when requested.
 *
 * Every way in installs into the library of the server the Plugins page views: this server, or a
 * machine picked in its header. A machine's install is sent through that machine's tunnel, so it is
 * the machine that fetches the link, unpacks the file and keeps the package; the chat path opens on
 * one of that machine's Agents, which installs into its own server's library.
 */
import { useState, type ChangeEvent, type ReactNode } from "react";

import type { PluginInstallOutcome } from "@prismshadow/penguin-library-machine/contract";
import {
  Button,
  ConfirmModal,
  FailureText,
  FieldLabel,
  HiddenFileInput,
  InfoPopover,
  ICONS,
  Input,
  Modal,
  Tabs,
  buttonClass,
  discardUnsaved,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
  useSaving,
  type Failure,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { AiExamples, PromptFold, useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import { ApiError, S, failureOf, toneInk } from "@prismshadow/penguin-web/internal";
import {
  buildPluginImportPrompt,
  isNpmPluginName,
  isPluginLink,
  isRepoSubpathLink,
  readReplaceQuestion,
  type ReplaceQuestion,
} from "./plugin-import-prompt";

const UPLOAD_LABEL_CLASS = buttonClass("secondary", "sm");

/** The import dialog's typed fields: what its close asks about, and what an install in flight holds. */
const PLUGIN_IMPORT_SCOPE = "plugin-import";

/** The dialog's draft: the npm and the link tab's values, and the agent tab's source. */
interface ImportDraft {
  npm: string;
  link: string;
  source: string;
}

/** What the fields hold as the dialog reads them: without the spaces around them. */
const trimmedDraft = (draft: ImportDraft): ImportDraft => ({
  npm: draft.npm.trim(),
  link: draft.link.trim(),
  source: draft.source.trim(),
});

/** The dialog's tabs, in order; the first is the one it opens on. */
export const IMPORT_TABS = ["agent", "zip", "npm", "link"] as const;
export type ImportTab = (typeof IMPORT_TABS)[number];
/** The tabs whose source the server installs as it is. */
export type DirectTab = Extract<ImportTab, "npm" | "link">;

/** Whether the npm tab (a package name) or the link tab (an https link) takes `input`. */
export function tabTakes(tab: DirectTab, input: string): boolean {
  return tab === "npm" ? isNpmPluginName(input) : isPluginLink(input);
}

/**
 * What the link field says of `input`: nothing (null) while it is empty or a link the tab takes;
 * `subpath` for a folder or a file inside a repository, which an Agent can port instead; and
 * `invalid` for anything else the tab does not take.
 */
export function linkFieldFault(input: string): "subpath" | "invalid" | null {
  if (input.trim() === "" || isPluginLink(input)) return null;
  return isRepoSubpathLink(input) ? "subpath" : "invalid";
}

/** The toast for what an install put on the server. */
export function installedToastText(outcome: PluginInstallOutcome): string {
  return outcome.unchanged === true
    ? S.plugins.importUnchangedToast(outcome.name, outcome.version)
    : S.plugins.importedToast(outcome.name, outcome.version);
}

/**
 * What one install from the npm or the link tab came to: installed, or why not to show — the
 * server's refusal, or a failure with its report.
 */
export type DirectInstallResult =
  | { kind: "installed"; outcome: PluginInstallOutcome | null }
  | { kind: "refused"; failure: Failure };

/**
 * Installs what the npm or the link tab holds through the Project's plugin route, on `server` (null
 * for this server, else the machine in view). A value that tab does not take is never sent: the
 * answer is null.
 */
export async function installFromTab(
  projectId: string,
  tab: DirectTab,
  input: string,
  server: string | null = null,
): Promise<DirectInstallResult | null> {
  const specifier = input.trim();
  if (!tabTakes(tab, specifier)) return null;
  try {
    const res = await api.installPlugin(projectId, specifier, null, server);
    return { kind: "installed", outcome: res.installed ?? null };
  } catch (e) {
    return { kind: "refused", failure: failureOf(e, { what: "a plugin install failed" }) };
  }
}

/**
 * What one package file upload came to: installed, a question about replacing another version, or
 * why not to show — a refusal, or a failure with its report.
 */
export type PluginUploadResult =
  | { kind: "installed"; outcome: PluginInstallOutcome | null }
  | { kind: "replace"; question: ReplaceQuestion }
  | { kind: "refused"; failure: Failure };

/**
 * Posts one package file (a zip or a `.tgz`) to the import route on `server` (null for this server,
 * else the machine in view) and reads the answer (the 409's question from its message).
 */
export async function uploadPluginArchive(
  projectId: string,
  dataBase64: string,
  overwrite: boolean,
  server: string | null = null,
): Promise<PluginUploadResult> {
  try {
    const res = await api.importPluginArchive(
      projectId,
      { dataBase64, ...(overwrite ? { overwrite: true } : {}) },
      server,
    );
    return { kind: "installed", outcome: res.installed ?? null };
  } catch (e) {
    const question =
      e instanceof ApiError && e.status === 409 && e.code === "plugin_exists"
        ? readReplaceQuestion(e.message)
        : null;
    return question !== null
      ? { kind: "replace", question }
      : { kind: "refused", failure: failureOf(e, { what: "a plugin archive install failed" }) };
  }
}

/** The file names the file tab offers: a zip, or a tarball as npm packs it. */
const PACKAGE_FILE_ACCEPT = ".zip,.tgz,.tar.gz";

/** A package file's name without its archive extension: what a toast names before the server answers. */
export function packageFileStem(fileName: string): string {
  return fileName.replace(/\.(zip|tgz|tar\.gz)$/i, "");
}

/** Where the dialog's body opens: a tab, and what its field holds — the npm or the link tab's value, or the agent tab's source. */
export interface ImportOpening {
  tab: ImportTab;
  value?: string;
}

/** The machine whose library the dialog installs into, when it is not this server. */
export interface ImportMachine {
  machineId: string;
  /** Its name as the Plugins page shows it. */
  label: string;
}

export interface ImportPluginTabsProps {
  projectId: string;
  /** The machine the Plugins page views; absent or null installs into this server's library. */
  machine?: ImportMachine | null;
  /** Where the body opens; the agent tab with nothing typed when absent. */
  initial?: ImportOpening;
  /** Opens a new chat draft holding the prompt; null when there is no Agent to send it to. */
  onOpenChat: ((text: string) => void) | null;
  /** After an install landed: what the server says it installed (null when it did not), and the name to fall back on. */
  onLanded: (outcome: PluginInstallOutcome | null, fallbackName: string) => void;
}

/** The dialog's body: the server-wide line, then the tabs with the active one's form. */
export function ImportPluginTabs({
  projectId,
  machine = null,
  initial = { tab: IMPORT_TABS[0] },
  onOpenChat,
  onLanded,
}: ImportPluginTabsProps) {
  /** The server every install goes to: the machine in view, else this server. */
  const server = machine?.machineId ?? null;
  const opened = (at: ImportTab) => (initial.tab === at ? (initial.value ?? "") : "");
  const [tab, setTab] = useState<ImportTab>(initial.tab);
  // What each tab holds survives a look at another tab.
  const form = useFormDraft<ImportDraft>(
    { npm: opened("npm"), link: opened("link"), source: opened("agent") },
    { scope: PLUGIN_IMPORT_SCOPE, normalize: trimmedDraft },
  );
  const typed = form.draft;
  const source = form.draft.source;
  const [installing, setInstalling] = useState(false);
  const [directError, setDirectError] = useState<ReactNode>(null);
  const [uploading, setUploading] = useState(false);
  // An install or an upload in flight holds the dialog's close until it answers.
  useSaving(installing || uploading, PLUGIN_IMPORT_SCOPE);
  const [uploadError, setUploadError] = useState<ReactNode>(null);
  // Non-null shows the replace confirm (the upload answered 409 plugin_exists).
  const [replacing, setReplacing] = useState<{
    dataBase64: string;
    question: ReplaceQuestion;
  } | null>(null);

  const trimmedSource = source.trim();
  const prompt = buildPluginImportPrompt(trimmedSource || S.plugins.importSourceToken, projectId);

  const installDirect = async (from: DirectTab) => {
    if (installing) return;
    setInstalling(true);
    setDirectError(null);
    const result = await installFromTab(projectId, from, typed[from], server);
    setInstalling(false);
    if (result?.kind === "installed") onLanded(result.outcome, typed[from].trim());
    else if (result?.kind === "refused") setDirectError(<FailureText failure={result.failure} />);
  };

  const upload = async (dataBase64: string, overwrite: boolean, fallbackName: string) => {
    setUploading(true);
    setUploadError(null);
    const result = await uploadPluginArchive(projectId, dataBase64, overwrite, server);
    setUploading(false);
    if (result.kind === "installed") {
      setReplacing(null);
      onLanded(result.outcome, fallbackName);
    } else if (result.kind === "replace") {
      setReplacing({ dataBase64, question: result.question });
    } else {
      setReplacing(null);
      setUploadError(<FailureText failure={result.failure} />);
    }
  };

  const onPickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadError(null);
    const fallbackName = packageFileStem(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      // Strip the `data:…;base64,` prefix.
      void upload(dataUrl.slice(dataUrl.indexOf(",") + 1), false, fallbackName);
    };
    reader.onerror = () => setUploadError(S.common.unknownError);
    reader.readAsDataURL(file);
  };

  /** The link tab's way out for a repository folder: the agent tab, the link as its source. */
  const askAgentWith = (link: string) => {
    form.patch({ source: link.trim() });
    setTab("agent");
    setDirectError(null);
  };

  const directPanel = (from: DirectTab) => {
    const value = typed[from];
    const npm = from === "npm";
    const fault = !npm
      ? linkFieldFault(value)
      : value.trim() === "" || tabTakes("npm", value)
        ? null
        : "invalid";
    // A folder link is a valid URL npm cannot install, not a malformed one: it reads as a muted
    // field hint with the way out beside it, not as a red error. Red (the `error` prop) stays for
    // a value the field rejects as wrong — a name on the link tab, an http: link.
    const error =
      fault === "invalid" ? (npm ? S.plugins.importNpmInvalid : S.plugins.importLinkInvalid) : null;
    return (
      <>
        <div className="flex items-center gap-1">
          <FieldLabel block={false}>
            {npm ? S.plugins.importNpmLabel : S.plugins.importLinkLabel}
          </FieldLabel>
          <InfoPopover label={npm ? S.plugins.importNpmLabel : S.plugins.importLinkLabel}>
            {npm ? S.plugins.importNpmWhy : S.plugins.importLinkWhy}
          </InfoPopover>
        </div>
        <div className="mt-1.5 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Input
              size="sm"
              aria-label={npm ? S.plugins.importNpmLabel : S.plugins.importLinkLabel}
              value={value}
              onChange={(e) => form.setDraft((d) => ({ ...d, [from]: e.target.value }))}
              placeholder={npm ? S.plugins.importNpmPlaceholder : S.plugins.importLinkPlaceholder}
              autoComplete="off"
              spellCheck={false}
              {...(error !== null ? { error } : {})}
            />
            {fault === "subpath" && (
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
                <span>{S.plugins.importLinkSubpath}</span>
                <Button size="sm" variant="link" onClick={() => askAgentWith(value)}>
                  {S.plugins.importLinkAskAgent}
                </Button>
              </p>
            )}
          </div>
          <Button
            size="sm"
            variant="primary"
            className="shrink-0"
            disabled={!tabTakes(from, value) || installing}
            aria-busy={installing}
            onClick={() => void installDirect(from)}
          >
            {installing ? S.plugins.installing : S.plugins.install}
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-fg-muted">{S.plugins.importCost}</p>
        <p className="mt-1 text-xs text-fg-muted">{S.plugins.importScriptsRun}</p>
        {directError !== null && (
          <p className={`mt-1.5 text-xs ${toneInk.danger}`}>{directError}</p>
        )}
      </>
    );
  };

  const zipPanel = (
    <>
      <p className="text-xs text-fg-muted">{S.plugins.importUploadDesc}</p>
      <label
        className={`${UPLOAD_LABEL_CLASS} mt-2.5 ${uploading ? "pointer-events-none opacity-60" : ""}`}
      >
        <HiddenFileInput accept={PACKAGE_FILE_ACCEPT} disabled={uploading} onChange={onPickFile} />
        {uploading ? S.plugins.installing : S.plugins.importUploadAction}
      </label>
      <p className="mt-1.5 text-xs text-fg-muted">{S.plugins.importScriptsRun}</p>
      {uploadError !== null && <p className={`mt-1.5 text-xs ${toneInk.danger}`}>{uploadError}</p>}
    </>
  );

  const agentPanel = (
    <>
      <div className="mt-2.5 space-y-3">
        <Input
          size="sm"
          label={S.plugins.importSourceLabel}
          info={S.plugins.importAgentWhy}
          infoLabel={S.plugins.importSourceLabel}
          value={source}
          onChange={(e) => form.patch({ source: e.target.value })}
          placeholder={S.plugins.importSourcePlaceholder}
          autoComplete="off"
        />
        <div className="style-penguin contents">
          <AiExamples
            examples={S.plugins.importExamples.map((example) => ({
              ...example,
              prompt: `https://github.com/Prism-Shadow/penguin-harness/tree/main/plugins/${example.key}`,
            }))}
            value={source}
            onChange={(source) => form.patch({ source })}
          />
        </div>
        <div className="style-penguin contents">
          <PromptFold text={prompt} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="primary"
            disabled={trimmedSource === "" || onOpenChat === null}
            onClick={() => onOpenChat?.(buildPluginImportPrompt(trimmedSource, projectId))}
          >
            {S.skills.importOpenChat}
          </Button>
        </div>
      </div>
    </>
  );

  /** Where every install goes: this server's library, or the machine's in view, by its name. */
  const destination =
    machine === null ? S.plugins.importDestination : S.plugins.importDestinationOn(machine.label);
  return (
    <div className="space-y-4">
      <h3 className="flex items-center gap-1 text-sm font-medium">
        {destination}
        <InfoPopover label={destination}>
          <p>{S.plugins.importServerWide}</p>
          <p className="mt-2">{S.plugins.importMcpNote}</p>
        </InfoPopover>
      </h3>
      <div>
        <Tabs
          items={IMPORT_TABS.map((key) => ({ key, label: S.plugins.importTabs[key] }))}
          active={tab}
          onChange={(next) => {
            setTab(next);
            setDirectError(null);
          }}
        />
        <div role="tabpanel" aria-label={S.plugins.importTabs[tab]} className="pt-4">
          {tab === "npm" || tab === "link"
            ? directPanel(tab)
            : tab === "zip"
              ? zipPanel
              : agentPanel}
        </div>
      </div>

      {/* Replace confirm: the import dialog stays beneath, so cancel returns to it; confirm
          sends the same zip again with overwrite. */}
      <ConfirmModal
        open={replacing !== null}
        title={S.plugins.replaceTitle}
        tone="primary"
        glyph={ICONS.download}
        confirmLabel={S.plugins.replaceAction}
        cancelLabel={S.common.cancel}
        busy={uploading}
        onClose={() => setReplacing(null)}
        onConfirm={() => {
          if (replacing !== null) {
            void upload(replacing.dataBase64, true, replacing.question.name);
          }
        }}
      >
        <div className="space-y-2 text-sm">
          <p>
            {replacing !== null
              ? S.plugins.replaceBody(
                  replacing.question.name,
                  replacing.question.installed,
                  replacing.question.incoming,
                )
              : ""}
          </p>
          <p className="text-xs text-fg-muted">{S.plugins.importCost}</p>
        </div>
      </ConfirmModal>
    </div>
  );
}

export interface ImportPluginModalProps {
  open: boolean;
  projectId: string;
  /** The machine the Plugins page views; absent or null installs into this server's library. */
  machine?: ImportMachine | null;
  /**
   * The Agent the chat path opens a draft with — the default Agent of the server installed into
   * (this server's, or the machine's); null leaves the path disabled.
   */
  agentId: string | null;
  onClose: () => void;
  /** After an install landed: the page reads the library and the Project's list again. */
  onInstalled: () => void;
}

export function ImportPluginModal({
  open,
  projectId,
  machine = null,
  agentId,
  onClose,
  onInstalled,
}: ImportPluginModalProps) {
  const { openAiChat } = useAiBridge();
  const requestClose = useGuardedClose(onClose, PLUGIN_IMPORT_SCOPE);

  const landed = (outcome: PluginInstallOutcome | null, fallbackName: string) => {
    const said =
      outcome === null
        ? S.plugins.deploymentInstalledToast(fallbackName)
        : installedToastText(outcome);
    toastSuccess(machine === null ? said : S.plugins.importedOnMachine(said, machine.label));
    onInstalled();
    onClose();
  };

  return (
    <Modal
      open={open}
      title={S.plugins.importPlugin}
      onClose={requestClose}
      widthClass="sm:max-w-lg"
    >
      <ImportPluginTabs
        projectId={projectId}
        machine={machine}
        onOpenChat={
          agentId === null
            ? null
            : (text) => {
                // The source goes with the chat, so nothing typed is left to lose; forgotten
                // first, or the leave guard would hold the move to the conversation.
                discardUnsaved(PLUGIN_IMPORT_SCOPE);
                openAiChat({ agentId, text, machineId: machine?.machineId ?? null });
                onClose();
              }
        }
        onLanded={landed}
      />
    </Modal>
  );
}
