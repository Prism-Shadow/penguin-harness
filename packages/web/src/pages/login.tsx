/**
 * Login page, the kit's login block: on the muted page, the product's mark and name, then one
 * `Card` (`CardHeader` > the "Sign in" title; `CardContent` > a `FieldGroup` of the username and
 * `PasswordInput` fields, the refusal as an `Alert`, the submit `Button`), then the first-run and
 * forgotten-password notes as `FieldDescription`s, and the page's language and colour mode as two
 * small `Select`s (the global preferences, following the device by default). No open
 * registration: accounts are created by admins in the user backend; first use claims the built-in
 * admin account through the link the server prints (the first note says so).
 *
 * It is also where a rejected sign-in link lands: the server redirects a spent or invalid claim here
 * with `?claimFailed=`, and the page raises a dialog over the form saying how to get a working link.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyButton,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Link,
  PasswordInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, LanguagesIcon, SunMoonIcon } from "lucide-react";
import { PenguinLogo } from "../lib/brand-logo-image";
import { isElectronRenderer } from "../lib/desktop-renderer";
import { S } from "../lib/strings";
import { useDocumentTitle } from "../lib/use-document-title";
import { useAuth } from "../state/auth";
import { useLocale, type LangPref } from "../state/locale";

import { useTheme, type ThemeMode } from "../state/theme";

import { failureNode } from "../lib/failure";
import { usePresence } from "../lib/swap-fade";

/** The docs' first sign-in steps: where the server prints the first-login link, and what it does. */
const FIRST_LOGIN_DOCS_URL = "https://penguin.ooo/docs/web-app";
/** The offline rescue for a forgotten admin password; a command, so it is the same in every language. */
const RESET_ADMIN_COMMAND = "penguin server reset-admin-password";

/**
 * "Forgot the admin password? Stop the server, then run:" over the command in code type. The
 * command and its copy button share one line of their own, so neither the button nor a mark of
 * punctuation is ever left on a line alone; on a screen too narrow for it the command itself wraps.
 */
function ForgotAdminNote() {
  return (
    <>
      {S.auth.forgotAdminNote}
      <span className="-mx-6 flex items-center justify-center gap-1">
        <code className="min-w-0 font-mono text-xs text-foreground">{RESET_ADMIN_COMMAND}</code>
        <CopyButton
          value={RESET_ADMIN_COMMAND}
          aria-label={S.auth.copyCommand}
          size="icon-xs"
          className="shrink-0"
        />
      </span>
    </>
  );
}

/** What a failed claim reports; the server writes `server` for every refused link. */
type ClaimFailure = "server";

/** Reads `?claimFailed=`; anything the server does not write is ignored rather than shown. */
function parseClaimFailure(value: string | null): ClaimFailure | null {
  return value === "server" ? value : null;
}

export function LoginPage() {
  useDocumentTitle(S.auth.login);
  const { login } = useAuth();
  const { mode, setMode } = useTheme();
  const { lang, setLang } = useLocale();
  const navigate = useNavigate();
  // The desktop shell prints no first-login link and signs its window in on every launch, so
  // its window gets that advice instead of the console's. The user agent cannot change while
  // the page is open, so this never flips under the reader.
  const [desktopWindow] = useState(() => isElectronRenderer(navigator.userAgent));
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  // Per-field required errors sit next to their input; `form` holds the auth failure (wrong user/password), which isn't specific to one field.
  const [errors, setErrors] = useState<{ userId?: string; password?: string; form?: ReactNode }>(
    {},
  );
  const [busy, setBusy] = useState(false);
  // The form's failure opens and closes on its height as it fades (lib/swap-fade.ts), still
  // saying what failed while it leaves; the fields' own errors do the same in the kit's
  // FieldError, which stays mounted for it.
  const formErrorRef = useRef<HTMLDivElement>(null);
  const formErrorMounted = usePresence(formErrorRef, errors.form !== undefined);
  const lastFormError = useRef<ReactNode>(null);
  if (errors.form !== undefined) lastFormError.current = errors.form;
  const userField = useId();
  const passwordField = useId();
  const clearErrors = () => setErrors((p) => (p.userId || p.password || p.form ? {} : p));

  // Read once from the landing address, which the effect below then strips: the dialog answers
  // the navigation that arrived here, so a reload must not raise it again and an address copied
  // out of the bar must not raise it for someone who never followed a link.
  const [searchParams] = useSearchParams();
  const [claimFailure] = useState<ClaimFailure | null>(() =>
    parseClaimFailure(searchParams.get("claimFailed")),
  );
  const [noticeOpen, setNoticeOpen] = useState(claimFailure !== null);
  useEffect(() => {
    if (claimFailure !== null) navigate("/login", { replace: true });
  }, [claimFailure, navigate]);

  const submit = async () => {
    const next: { userId?: string; password?: string } = {};
    if (!userId.trim()) next.userId = S.auth.signInUsernameRequired;
    if (!password) next.password = S.auth.signInPasswordRequired;
    if (next.userId || next.password) {
      setErrors(next);
      // The fields mark themselves invalid on this render; put the caret in the first.
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('form [aria-invalid="true"]')?.focus(),
      );
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await login(userId.trim(), password);
      navigate("/chat", { replace: true });
    } catch (e) {
      setErrors({ form: failureNode(e, { what: "signing in failed" }) });
    } finally {
      setBusy(false);
    }
  };

  const themeOptions: ReadonlyArray<{ value: ThemeMode; label: string }> = [
    { value: "light", label: S.settings.themeLight },
    { value: "dark", label: S.settings.themeDark },
    { value: "system", label: S.settings.followSystem },
  ];
  const langOptions: ReadonlyArray<{ value: LangPref; label: string }> = [
    { value: "en", label: S.settings.langEn },
    { value: "zh", label: S.settings.langZh },
    { value: "system", label: S.settings.followSystem },
  ];

  return (
    // The page is the canvas and the card the surface raised on it, in both modes: the card is the
    // lighter of the two, with its ring. The column is anchored from the top, at the offset that
    // centres it while the form is at rest (about 110 spacing units tall): an error under a field
    // then grows the card downward, and no field above it moves.
    // ui-allow page-background: before sign-in there is no shell and no wallpaper to cover
    <main className="style-penguin flex min-h-full flex-col items-center gap-6 bg-background p-6 pt-[max(calc(var(--window-band-height,0px)_+_1.5rem),calc(50svh_-_var(--spacing)_*_55))] md:px-10 md:pb-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-2 self-center font-medium">
          <PenguinLogo className="size-6 rounded-md" />
          {S.appName}
        </div>
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl font-semibold">
              <h1>{S.auth.login}</h1>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <FieldGroup>
                <Field data-invalid={errors.userId !== undefined || undefined}>
                  <FieldLabel htmlFor={userField}>{S.common.username}</FieldLabel>
                  <Input
                    id={userField}
                    required
                    value={userId}
                    onChange={(e) => {
                      setUserId(e.target.value);
                      clearErrors();
                    }}
                    aria-invalid={errors.userId !== undefined || undefined}
                    autoComplete="username"
                    autoFocus
                  />
                  <FieldError>{errors.userId}</FieldError>
                </Field>
                <Field data-invalid={errors.password !== undefined || undefined}>
                  <FieldLabel htmlFor={passwordField}>{S.auth.password}</FieldLabel>
                  <PasswordInput
                    id={passwordField}
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearErrors();
                    }}
                    aria-invalid={errors.password !== undefined || undefined}
                    autoComplete="current-password"
                  />
                  <FieldError>{errors.password}</FieldError>
                </Field>
                {formErrorMounted && (
                  <Alert ref={formErrorRef} variant="destructive" inert={errors.form === undefined}>
                    <CircleAlertIcon />
                    <AlertDescription>{errors.form ?? lastFormError.current}</AlertDescription>
                  </Alert>
                )}
                <Field>
                  <Button type="submit" disabled={busy}>
                    {busy && <Spinner />}
                    {S.auth.login}
                  </Button>
                </Field>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
        {/* The admin's own password has the one rescue the page can name, every other account's the
            admin. The first sign-in steps live in the docs, a link away. */}
        <FieldDescription className="flex flex-col items-center gap-1 px-6 text-center">
          <span>
            <ForgotAdminNote />
          </span>
          <span>{S.auth.forgotOtherAccounts}</span>
          {/* The desktop shell prints no first-login link and signs its window in on every
              launch, so its window says that instead of pointing at the docs' first steps. */}
          {desktopWindow ? (
            <span>{S.auth.firstLoginDesktop}</span>
          ) : (
            <Link href={FIRST_LOGIN_DOCS_URL} external>
              {S.auth.firstLoginHelp}
            </Link>
          )}
        </FieldDescription>
        {/* The page's own preferences: the same ones Settings changes once signed in. */}
        <div className="flex flex-wrap justify-center gap-2">
          <Select
            items={langOptions}
            value={lang}
            onValueChange={(value) => {
              if (value !== null) setLang(value as LangPref);
            }}
          >
            <SelectTrigger size="sm" aria-label={S.settings.language}>
              <LanguagesIcon />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {langOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            items={themeOptions}
            value={mode}
            onValueChange={(value) => {
              if (value !== null) setMode(value as ThemeMode);
            }}
          >
            <SelectTrigger size="sm" aria-label={S.settings.colorMode}>
              <SunMoonIcon />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {themeOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {/* Over the form, never instead of it: the link is one way in and the password form is the
          other, so the dialog explains and steps aside. */}
      <Dialog open={noticeOpen} onOpenChange={setNoticeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{S.auth.claimFailedTitle}</DialogTitle>
            <DialogDescription>{S.auth.claimFailedServer}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setNoticeOpen(false)}>{S.common.gotIt}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
