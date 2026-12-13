/**
 * Server-wide plugin imports: an Agent reviews any source, while npm, repository links and zip
 * packages can be installed directly. Each tab keeps its own draft; leaving asks before losing
 * typed input, and an install in flight holds the dialog open. Examples only fill the source;
 * the folded prompt becomes a new chat draft when requested.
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
  DialogContent,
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
import {
  ReportIssueAction,
  discardUnsaved,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
  useSaving,
  type Failure,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { AiExamples, PromptFold, useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import { ApiError, S, failureOf } from "@prismshadow/penguin-web/internal";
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
 * Installs what the npm or the link tab holds through the Project's plugin route. A value that
 * tab does not take is never sent: the answer is null.
 */
export async function installFromTab(
  projectId: string,
  tab: DirectTab,
  input: string,
): Promise<DirectInstallResult | null> {
  const specifier = input.trim();
  if (!tabTakes(tab, specifier)) return null;
  try {
    const res = await api.installPlugin(projectId, specifier);
    return { kind: "installed", outcome: res.installed ?? null };
  } catch (e) {
    return { kind: "refused", failure: failureOf(e, { what: "a plugin install failed" }) };
  }
}

/**
 * What one zip upload came to: installed, a question about replacing another version, or why not
 * to show — a refusal, or a failure with its report.
 */
export type PluginUploadResult =
  | { kind: "installed"; outcome: PluginInstallOutcome | null }
  | { kind: "replace"; question: ReplaceQuestion }
  | { kind: "refused"; failure: Failure };

/**
 * A failure's words for the FieldError under its tab (the kit's Forms pattern puts an error
 * under its field), with 「[报告问题]」 after them when the app has a report to offer.
 */
function failureWords(failure: Failure): ReactNode {
  if (failure.report === null) return failure.text;
  return (
    <>
      {failure.text} <ReportIssueAction report={failure.report} />
    </>
  );
}

/** Posts one zip to the import route and reads the answer (the 409's question from its message). */
export async function uploadPluginArchive(
  projectId: string,
  dataBase64: string,
  overwrite: boolean,
): Promise<PluginUploadResult> {
  try {
    const res = await api.importPluginArchive(projectId, {
      dataBase64,
      ...(overwrite ? { overwrite: true } : {}),
    });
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

/** Where the dialog's body opens: a tab, and what its field holds — the npm or the link tab's value, or the agent tab's source. */
export interface ImportOpening {
  tab: ImportTab;
  value?: string;
}

export interface ImportPluginTabsProps {
  projectId: string;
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
  initial = { tab: IMPORT_TABS[0] },
  onOpenChat,
  onLanded,
}: ImportPluginTabsProps) {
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
    const result = await installFromTab(projectId, from, typed[from]);
    setInstalling(false);
    if (result?.kind === "installed") onLanded(result.outcome, typed[from].trim());
    else if (result?.kind === "refused") setDirectError(failureWords(result.failure));
  };

  const upload = async (dataBase64: string, overwrite: boolean, fallbackName: string) => {
    setUploading(true);
    setUploadError(null);
    const result = await uploadPluginArchive(projectId, dataBase64, overwrite);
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

  const onPickFile = (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    const fallbackName = file.name.replace(/\.zip$/i, "");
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
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-48 flex-1">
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
              {error !== null && (
                <FieldError id={`${fieldId}-${from}-error`} className="mt-1.5">
                  {error}
                </FieldError>
              )}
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
            <Button
              className="shrink-0"
              disabled={installing}
              aria-busy={installing}
              onClick={() => {
                if (!tabTakes(from, value)) {
                  // Said under the field (or, for a repository folder, the way out beside
                  // its hint takes the caret); nothing is sent.
                  setTried((t) => ({ ...t, [from]: true }));
                  requestAnimationFrame(() =>
                    (fault === "subpath"
                      ? document.getElementById(`${fieldId}-${from}-ask`)
                      : document.getElementById(`${fieldId}-${from}`)
                    )?.focus(),
                  );
                  return;
                }
                void installDirect(from);
              }}
            >
              {installing && <Spinner />}
              {installing ? S.plugins.installing : S.plugins.install}
            </Button>
          </div>
          <FieldDescription>{S.plugins.importCost}</FieldDescription>
          <FieldDescription>{S.plugins.importScriptsRun}</FieldDescription>
        </Field>
        {directError !== null && <FieldError className="mt-2">{directError}</FieldError>}
      </>
    );
  };

  const zipPanel = (
    <Field data-invalid={uploadError !== null || undefined}>
      <FileUpload
        accept=".zip"
        value={[]}
        disabled={uploading}
        onValueChange={(files) => onPickFile(files[0])}
        onFileReject={() => setUploadError(S.plugins.importZipOnly)}
      >
        <FileUploadDropzone aria-label={S.plugins.importUploadAction} className="gap-2 py-8">
          {uploading ? <Spinner className="size-5" /> : <UploadIcon className="size-5" />}
          <span className="text-sm font-medium">
            {uploading ? S.plugins.installing : S.plugins.importUploadAction}
          </span>
          <span className="text-xs text-muted-foreground">{S.plugins.importUploadDrop}</span>
        </FileUploadDropzone>
      </FileUpload>
      <FieldDescription>{S.plugins.importUploadDesc}</FieldDescription>
      <FieldDescription>{S.plugins.importScriptsRun}</FieldDescription>
      {uploadError !== null && <FieldError>{uploadError}</FieldError>}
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
          {sourceError && <FieldError>{S.plugins.importSourceRequired}</FieldError>}
        </Field>
        <AiExamples
          examples={S.plugins.importExamples.map((example) => ({
            ...example,
            prompt: `https://github.com/Prism-Shadow/penguin-harness/tree/main/plugins/${example.key}`,
          }))}
          value={source}
          onChange={(source) => form.patch({ source })}
        />
        <PromptFold text={prompt} />
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={onOpenChat === null}
            onClick={() => {
              // Checked on the press (the kit's Forms pattern): said under the source.
              if (trimmedSource === "") {
                setSourceMissing(true);
                document.getElementById(`${fieldId}-source`)?.focus();
                return;
              }
              onOpenChat?.(buildPluginImportPrompt(trimmedSource, projectId));
            }}
          >
            {S.skills.importOpenChat}
          </Button>
        </div>
      </div>
    </>
  );

  return (
    <div className="space-y-4">
      <h3 className="flex items-center gap-1 text-sm font-medium">
        {S.plugins.importDestination}
        <InfoPopover subject={S.plugins.importDestination}>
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
    </div>
  );
}

export interface ImportPluginModalProps {
  open: boolean;
  projectId: string;
  /** The Agent the chat path opens a draft with — the Project's default; null leaves the path disabled. */
  agentId: string | null;
  onClose: () => void;
  /** After an install landed: the page reads the library and the Project's list again. */
  onInstalled: () => void;
}

export function ImportPluginModal({
  open,
  projectId,
  agentId,
  onClose,
  onInstalled,
}: ImportPluginModalProps) {
  const { openAiChat } = useAiBridge();
  const requestClose = useGuardedClose(onClose, PLUGIN_IMPORT_SCOPE);

  const landed = (outcome: PluginInstallOutcome | null, fallbackName: string) => {
    toastSuccess(
      outcome === null
        ? S.plugins.deploymentInstalledToast(fallbackName)
        : installedToastText(outcome),
    );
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.plugins.importPlugin}</DialogTitle>
        </DialogHeader>
        <ImportPluginTabs
          projectId={projectId}
          onOpenChat={
            agentId === null
              ? null
              : (text) => {
                  // The source goes with the chat, so nothing typed is left to lose; forgotten
                  // first, or the leave guard would hold the move to the conversation.
                  discardUnsaved(PLUGIN_IMPORT_SCOPE);
                  openAiChat({ agentId, text });
                  onClose();
                }
          }
          onLanded={landed}
        />
      </DialogContent>
    </Dialog>
  );
}
