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
import { useId, useState, type ReactNode } from "react";

import type { PluginInstallOutcome } from "@prismshadow/penguin-library-machine/contract";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogAction,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FileUpload,
  FileUploadDropzone,
  InfoPopover,
  Input,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@prismshadow/penguin-kit";
import { UploadIcon } from "lucide-react";
import type { Failure } from "@prismshadow/penguin-web/internal";
import {
  discardUnsaved,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
  useSaving,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { AiExamples, PromptFold, useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import {
  ApiError,
  PluginIcon,
  S,
  failureOf,
  failureWords,
} from "@prismshadow/penguin-web/internal";
import {
  buildPluginImportPrompt,
  isNpmPluginName,
  isPluginLink,
  isRepoSubpathLink,
  readReplaceQuestion,
  type ReplaceQuestion,
} from "./plugin-import-prompt";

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
  /** The footer's Cancel: the dialog's guarded close. */
  onCancel?: () => void;
}

/**
 * The dialog's body and footer: the server-wide line, then the tabs with the active one's form,
 * and one ruled footer on every tab — Cancel, then the tab's primary at the trailing edge (Open
 * chat on the Agent tab, Install on the others; on the zip tab Install waits for a chosen file).
 */
export function ImportPluginTabs({
  projectId,
  machine = null,
  initial = { tab: IMPORT_TABS[0] },
  onOpenChat,
  onLanded,
  onCancel,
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
  /**
   * Install was pressed on this tab (the kit's Forms pattern checks on the press); a value the
   * dialog opened with counts, since it was handed over by an earlier step.
   */
  const [tried, setTried] = useState<Record<DirectTab, boolean>>({
    npm: initial.tab === "npm" && (initial.value ?? "") !== "",
    link: initial.tab === "link" && (initial.value ?? "") !== "",
  });
  const [uploading, setUploading] = useState(false);
  // An install or an upload in flight holds the dialog's close until it answers.
  useSaving(installing || uploading, PLUGIN_IMPORT_SCOPE);
  const [uploadError, setUploadError] = useState<ReactNode>(null);
  /** The zip chosen on its tab: installed when the footer's Install is pressed. */
  const [zipFile, setZipFile] = useState<File | null>(null);
  // Non-null shows the replace confirm (the upload answered 409 plugin_exists).
  const [replacing, setReplacing] = useState<{
    dataBase64: string;
    question: ReplaceQuestion;
  } | null>(null);

  const fieldId = useId();
  const trimmedSource = source.trim();
  /** Open chat was pressed with no source; the note goes once one is typed. */
  const [sourceMissing, setSourceMissing] = useState(false);
  const sourceError = sourceMissing && trimmedSource === "";
  const prompt = buildPluginImportPrompt(trimmedSource || S.plugins.importSourceToken, projectId);

  const installDirect = async (from: DirectTab) => {
    if (installing) return;
    setInstalling(true);
    setDirectError(null);
    const result = await installFromTab(projectId, from, typed[from], server);
    setInstalling(false);
    if (result?.kind === "installed") onLanded(result.outcome, typed[from].trim());
    else if (result?.kind === "refused") setDirectError(failureWords(result.failure));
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
      setUploadError(failureWords(result.failure));
    }
  };

  const uploadZip = (file: File | null) => {
    if (!file || uploading) return;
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

  /** What the npm or the link field says of its value: see {@link linkFieldFault}. */
  const faultOf = (from: DirectTab) => {
    const value = typed[from];
    return from === "link"
      ? linkFieldFault(value)
      : value.trim() === "" || tabTakes("npm", value)
        ? null
        : "invalid";
  };

  /** The footer's Install on the npm or the link tab: checked on the press, sent when it takes. */
  const pressInstall = (from: DirectTab) => {
    const value = typed[from];
    if (!tabTakes(from, value)) {
      // Said under the field (or, for a repository folder, the way out beside its hint takes
      // the caret); nothing is sent.
      setTried((t) => ({ ...t, [from]: true }));
      requestAnimationFrame(() =>
        (faultOf(from) === "subpath"
          ? document.getElementById(`${fieldId}-${from}-ask`)
          : document.getElementById(`${fieldId}-${from}`)
        )?.focus(),
      );
      return;
    }
    void installDirect(from);
  };

  /** The footer's Open chat on the Agent tab: checked on the press, said under the source. */
  const pressOpenChat = () => {
    if (trimmedSource === "") {
      setSourceMissing(true);
      document.getElementById(`${fieldId}-source`)?.focus();
      return;
    }
    onOpenChat?.(buildPluginImportPrompt(trimmedSource, projectId));
  };

  const directPanel = (from: DirectTab) => {
    const value = typed[from];
    const npm = from === "npm";
    const fault = faultOf(from);
    // A folder link is a valid URL npm cannot install, not a malformed one: it reads as a muted
    // field hint with the way out beside it, not as a red error. Red (the `error` prop) stays for
    // a value the field rejects as wrong — a name on the link tab, an http: link.
    const error = !tried[from]
      ? null
      : value.trim() === ""
        ? npm
          ? S.plugins.importNpmRequired
          : S.plugins.importLinkRequired
        : fault === "invalid"
          ? npm
            ? S.plugins.importNpmInvalid
            : S.plugins.importLinkInvalid
          : null;
    const label = npm ? S.plugins.importNpmLabel : S.plugins.importLinkLabel;
    return (
      <>
        <Field data-invalid={error !== null || undefined}>
          <div className="flex items-center gap-1">
            <FieldLabel htmlFor={`${fieldId}-${from}`}>{label}</FieldLabel>
            <InfoPopover subject={label}>
              {npm ? S.plugins.importNpmWhy : S.plugins.importLinkWhy}
            </InfoPopover>
          </div>
          <div>
            <div>
              <Input
                id={`${fieldId}-${from}`}
                aria-label={label}
                value={value}
                onChange={(e) => form.setDraft((d) => ({ ...d, [from]: e.target.value }))}
                placeholder={npm ? S.plugins.importNpmPlaceholder : S.plugins.importLinkPlaceholder}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={error !== null || undefined}
                {...(error !== null ? { "aria-describedby": `${fieldId}-${from}-error` } : {})}
              />
              <FieldError id={`${fieldId}-${from}-error`} className="mt-1.5">
                {error}
              </FieldError>
              {fault === "subpath" && (
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span>{S.plugins.importLinkSubpath}</span>
                  <Button
                    id={`${fieldId}-${from}-ask`}
                    size="xs"
                    variant="link"
                    className="h-auto px-0"
                    onClick={() => askAgentWith(value)}
                  >
                    {S.plugins.importLinkAskAgent}
                  </Button>
                </p>
              )}
            </div>
          </div>
          <FieldDescription>{S.plugins.importCost}</FieldDescription>
          <FieldDescription>{S.plugins.importScriptsRun}</FieldDescription>
        </Field>
        <FieldError className="mt-2">{directError}</FieldError>
      </>
    );
  };

  const zipPanel = (
    <Field data-invalid={uploadError !== null || undefined}>
      <FileUpload
        accept={PACKAGE_FILE_ACCEPT}
        value={zipFile === null ? [] : [zipFile]}
        disabled={uploading}
        onValueChange={(files) => {
          setUploadError(null);
          setZipFile(files[0] ?? null);
        }}
        onFileReject={() => setUploadError(S.plugins.importZipOnly)}
      >
        <FileUploadDropzone aria-label={S.plugins.importUploadAction} className="gap-2 py-8">
          {uploading ? <Spinner className="size-5" /> : <UploadIcon className="size-5" />}
          <span className="text-sm font-medium break-all">
            {uploading ? S.plugins.installing : (zipFile?.name ?? S.plugins.importUploadAction)}
          </span>
          <span className="text-xs text-muted-foreground">{S.plugins.importUploadDrop}</span>
        </FileUploadDropzone>
      </FileUpload>
      <FieldDescription>{S.plugins.importUploadDesc}</FieldDescription>
      <FieldDescription>{S.plugins.importScriptsRun}</FieldDescription>
      <FieldError>{uploadError}</FieldError>
    </Field>
  );

  const agentPanel = (
    <>
      <div className="mt-2.5 space-y-3">
        <Field data-invalid={sourceError || undefined}>
          <FieldLabel htmlFor={`${fieldId}-source`} info={S.plugins.importAgentWhy}>
            {S.plugins.importSourceLabel}
          </FieldLabel>
          <Input
            id={`${fieldId}-source`}
            aria-invalid={sourceError || undefined}
            value={source}
            onChange={(e) => form.patch({ source: e.target.value })}
            placeholder={S.plugins.importSourcePlaceholder}
            autoComplete="off"
          />
          <FieldError>{sourceError ? S.plugins.importSourceRequired : null}</FieldError>
        </Field>
        <AiExamples
          examples={S.plugins.importExamples.map((example) => ({
            ...example,
            icon: <PluginIcon plugin={{ package: `@penguinharness/${example.key}` }} size={32} />,
            prompt: `https://github.com/Prism-Shadow/penguin-harness/tree/main/plugins/${example.key}`,
          }))}
          value={source}
          onChange={(source) => form.patch({ source })}
        />
        <PromptFold text={prompt} />
      </div>
    </>
  );

  const busy = installing || uploading;
  const primary =
    tab === "agent" ? (
      <Button disabled={onOpenChat === null} onClick={pressOpenChat}>
        {S.skills.importOpenChat}
      </Button>
    ) : (
      <Button
        disabled={busy || (tab === "zip" && zipFile === null)}
        aria-busy={busy}
        onClick={() => (tab === "zip" ? uploadZip(zipFile) : pressInstall(tab))}
      >
        {busy && <Spinner />}
        {busy ? S.plugins.installing : S.plugins.install}
      </Button>
    );

  /** Where every install goes: this server's library, or the machine's in view, by its name. */
  const destination =
    machine === null ? S.plugins.importDestination : S.plugins.importDestinationOn(machine.label);
  return (
    <>
      <DialogBody className="space-y-4">
        <h3 className="flex items-center gap-1 text-sm font-medium">
          {destination}
          <InfoPopover subject={destination}>
            <p>{S.plugins.importServerWide}</p>
            <p className="mt-2">{S.plugins.importMcpNote}</p>
          </InfoPopover>
        </h3>
        <Tabs
          value={tab}
          onValueChange={(next) => {
            setTab(next as ImportTab);
            setDirectError(null);
          }}
        >
          <TabsList variant="line" className="w-full justify-start overflow-x-auto">
            {IMPORT_TABS.map((key) => (
              <TabsTrigger key={key} value={key}>
                {S.plugins.importTabs[key]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value={tab} className="pt-3">
            {tab === "npm" || tab === "link"
              ? directPanel(tab)
              : tab === "zip"
                ? zipPanel
                : agentPanel}
          </TabsContent>
        </Tabs>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          {S.common.cancel}
        </Button>
        {primary}
      </DialogFooter>

      {/* Replace confirm: the import dialog stays beneath, so cancel returns to it; confirm
          sends the same zip again with overwrite. */}
      <AlertDialog
        open={replacing !== null}
        onOpenChange={(open) => {
          if (!open && !uploading) setReplacing(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.plugins.replaceTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {replacing !== null
                ? S.plugins.replaceBody(
                    replacing.question.name,
                    replacing.question.installed,
                    replacing.question.incoming,
                  )
                : ""}
            </AlertDialogDescription>
            <p className="text-xs text-muted-foreground">{S.plugins.importCost}</p>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={uploading}>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={uploading}
              onClick={() => {
                if (replacing !== null) {
                  void upload(replacing.dataBase64, true, replacing.question.name);
                }
              }}
            >
              {uploading && <Spinner />}
              {S.plugins.replaceAction}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      {/* Pinned at the top: switching to a taller tab grows the dialog downward, so the tab strip
          stays under the pointer. */}
      <DialogContent placement="top" className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.plugins.importPlugin}</DialogTitle>
        </DialogHeader>
        <ImportPluginTabs
          projectId={projectId}
          machine={machine}
          onCancel={requestClose}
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
      </DialogContent>
    </Dialog>
  );
}
