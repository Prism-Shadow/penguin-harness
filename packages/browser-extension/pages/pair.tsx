/**
 * The extension's settings: the paired servers, how each connection stands, with Reconnect and
 * Remove; the form that pairs one more, from the address and the code the Web App shows; and the
 * language and theme of the extension's pages.
 */
import {
  Button,
  Empty,
  EmptyTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Heading,
  Input,
  InsetGroup,
  InsetGroupContent,
  InsetGroupFootnote,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Link,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Status,
  Text,
} from "@prismshadow/penguin-kit";
import { useRef, useState, type FormEvent } from "react";
import {
  currentPlatform,
  deviceName,
  isUpdateAvailable,
  pair,
  type PairError,
} from "../src/pairing.js";
import {
  parseLanguagePref,
  parseThemePref,
  readServers,
  readStatus,
  removeServer,
  setLanguagePref,
  setThemePref,
} from "../src/storage.js";
import { LANGUAGE_NAMES, UI_LANGUAGES, type Strings } from "../src/strings.js";
import {
  needsReconnect,
  openPage,
  reconnect,
  ServerRow,
  usePrefs,
  useStored,
  useStrings,
} from "./page.js";

const extensionVersion = chrome.runtime.getManifest().version;

const readPaired = async () => {
  const [servers, status] = await Promise.all([readServers(), readStatus()]);
  return { servers, status };
};

function Servers() {
  const strings = useStrings();
  const [paired] = useStored(readPaired);
  if (paired === null) return null;
  return (
    <InsetGroup>
      <InsetGroupLabel>{strings.pairedTitle}</InsetGroupLabel>
      <InsetGroupContent id="servers">
        {paired.servers.length === 0 && (
          <Empty>
            <EmptyTitle>{strings.pairedNone}</EmptyTitle>
          </Empty>
        )}
        {paired.servers.map((server) => (
          <ServerRow
            key={server.origin}
            server={server}
            // With http:// or https://: it says whether the connection is encrypted.
            name={server.origin}
            state={paired.status[server.origin]}
            facts={
              <>
                <ItemDescription>
                  {strings.pairedBy(server.user.displayName ?? server.user.userId)}
                </ItemDescription>
                {/* A connection that ended over the versions says so itself. */}
                {paired.status[server.origin]?.status !== "protocol_mismatch" &&
                  isUpdateAvailable(extensionVersion, server.serverVersion) && (
                    <ItemDescription>
                      {strings.updateAvailable(server.serverVersion)}
                    </ItemDescription>
                  )}
              </>
            }
            actions={
              <>
                {needsReconnect(paired.status[server.origin]) && (
                  <Button size="sm" variant="outline" onClick={() => reconnect(server.origin)}>
                    {strings.reconnect}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => void removeServer(server.origin)}>
                  {strings.remove}
                </Button>
              </>
            }
          />
        ))}
      </InsetGroupContent>
      {paired.servers.length > 0 && <InsetGroupFootnote>{strings.removeHint}</InsetGroupFootnote>}
    </InsetGroup>
  );
}

function errorText(error: PairError, copy: Strings): string {
  switch (error.code) {
    case "url_empty":
      return copy.errorUrlEmpty;
    case "url_invalid":
      return copy.errorUrlInvalid;
    case "url_scheme":
      return copy.errorUrlScheme;
    case "code_invalid":
      return copy.errorCode;
    case "unreachable":
      return copy.errorUnreachable(error.origin);
    case "refused":
      return copy.errorRefused(error.message);
    case "bad_response":
      return copy.errorBadResponse;
  }
}

/** Whether the code is what went wrong; everything else is about the address. */
const ofCode = (error: PairError) => error.code === "code_invalid" || error.code === "refused";

type Outcome = { paired: string } | { error: PairError } | null;

function PairForm() {
  const strings = useStrings();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const url = useRef<HTMLInputElement>(null);
  const code = useRef<HTMLInputElement>(null);
  const error = outcome !== null && "error" in outcome ? outcome.error : null;
  const urlError = error !== null && !ofCode(error);
  const codeError = error !== null && ofCode(error);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      const answer = await pair({
        serverUrl: url.current!.value,
        code: code.current!.value,
        extensionVersion,
        name: deviceName(navigator.userAgent, currentPlatform()),
      });
      if (answer.ok) {
        url.current!.value = "";
        code.current!.value = "";
        setOutcome({ paired: answer.server.label });
      } else {
        setOutcome({ error: answer.error });
        (ofCode(answer.error) ? code : url).current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <InsetGroup>
      <InsetGroupLabel>{strings.addTitle}</InsetGroupLabel>
      <InsetGroupContent>
        <form id="pair-form" noValidate onSubmit={(event) => void submit(event)} className="p-4">
          <FieldGroup>
            <Field data-invalid={urlError || undefined}>
              <FieldLabel htmlFor="server-url">{strings.serverUrlLabel}</FieldLabel>
              <Input
                ref={url}
                id="server-url"
                inputMode="url"
                autoComplete="url"
                spellCheck={false}
                placeholder={strings.serverUrlPlaceholder}
                aria-invalid={urlError || undefined}
              />
              {urlError && <FieldError>{errorText(error, strings)}</FieldError>}
            </Field>
            <Field data-invalid={codeError || undefined}>
              <FieldLabel htmlFor="code">{strings.codeLabel}</FieldLabel>
              <Input
                ref={code}
                id="code"
                placeholder={strings.codePlaceholder}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={codeError || undefined}
              />
              {codeError && <FieldError>{errorText(error, strings)}</FieldError>}
              <FieldDescription>
                {strings.codeHint}{" "}
                <Link href={strings.docsUrl} target="_blank" rel="noopener">
                  {strings.docsLink}
                </Link>
              </FieldDescription>
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button id="connect" type="submit" aria-disabled={busy || undefined}>
                {busy ? strings.connecting : strings.connect}
              </Button>
              <div role="status" id="pair-message">
                {outcome !== null && "paired" in outcome && (
                  <Status status="success">{strings.paired(outcome.paired)}</Status>
                )}
              </div>
            </div>
          </FieldGroup>
        </form>
      </InsetGroupContent>
    </InsetGroup>
  );
}

function Look() {
  const strings = useStrings();
  const prefs = usePrefs();
  const languages = [
    ...UI_LANGUAGES.map((value) => ({ value: value as string, label: LANGUAGE_NAMES[value] })),
    { value: "system", label: strings.languageSystem },
  ];
  return (
    <InsetGroup>
      <InsetGroupLabel>{strings.lookTitle}</InsetGroupLabel>
      <InsetGroupContent>
        <Item size="sm">
          <ItemContent>
            <ItemTitle>{strings.languageLabel}</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Select
              items={languages}
              value={prefs.language}
              onValueChange={(value) => void setLanguagePref(parseLanguagePref(value))}
            >
              <SelectTrigger id="language" aria-label={strings.languageLabel}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {languages.map((language) => (
                  <SelectItem key={language.value} value={language.value}>
                    {language.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ItemActions>
        </Item>
        <Item size="sm">
          <ItemContent>
            <ItemTitle>{strings.themeLabel}</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Segmented
              id="theme"
              aria-label={strings.themeLabel}
              value={prefs.theme}
              onValueChange={(value) => void setThemePref(parseThemePref(value))}
            >
              <SegmentedItem value="light">{strings.themeLight}</SegmentedItem>
              <SegmentedItem value="dark">{strings.themeDark}</SegmentedItem>
              <SegmentedItem value="system">{strings.themeSystem}</SegmentedItem>
            </Segmented>
          </ItemActions>
        </Item>
      </InsetGroupContent>
    </InsetGroup>
  );
}

function Settings() {
  const strings = useStrings();
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 px-6 py-10">
      <header className="flex items-start gap-4">
        <img src="../icons/penguin-logo.svg" alt="" className="size-12" />
        <div className="min-w-0">
          <Heading level={4} render={<h1 />} aria-level={1}>
            {strings.pairHeading}
          </Heading>
          <Text variant="muted" id="intro" className="mt-1">
            {strings.pairIntro}
          </Text>
        </div>
      </header>
      <Servers />
      <PairForm />
      <Look />
    </main>
  );
}

openPage(<Settings />);
