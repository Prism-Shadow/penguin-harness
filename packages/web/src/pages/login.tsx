/**
 * Login page: brand penguin logo above the form + centered large
 * title + full-width primary button. Background is only the circuit-trace animation (the logo belongs to
 * the form area, not the background graphics); top-right corner has language and theme settings (reuses
 * global preferences, defaults to following the device). No open registration: accounts are created by
 * admins in the user backend; first use logs in with the built-in admin account (hinted in the footer).
 *
 * It is also where a rejected sign-in link lands: the server redirects a spent or invalid claim here
 * with `?claimFailed=`, and the page raises a dialog over the form saying how to get a working link.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  PasswordInput,
  Segmented,
  SegmentedItem,
  Spinner,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon } from "lucide-react";
import { PenguinLogo } from "@prismshadow/penguin-ui";
import { PENGUIN_LOGO_URL } from "../lib/brand-logo";
import { S } from "../lib/strings";
import { useDocumentTitle } from "../lib/use-document-title";
import { useAuth } from "../state/auth";
import { useLocale, type LangPref } from "../state/locale";

import { useTheme, type ThemeMode } from "../state/theme";

import { LoginCircuit } from "./login-circuit";
import { failureNode } from "../lib/failure";

/** Which advice a failed claim asks for; the server decides it from the deployment, not from the token. */
type ClaimFailure = "desktop" | "server";

/** Reads `?claimFailed=`; anything the server did not write is ignored rather than shown. */
function parseClaimFailure(value: string | null): ClaimFailure | null {
  return value === "desktop" || value === "server" ? value : null;
}

export function LoginPage() {
  useDocumentTitle(S.auth.login);
  const { login } = useAuth();
  const { mode, setMode } = useTheme();
  const { lang, setLang } = useLocale();
  const navigate = useNavigate();
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  // Per-field required errors sit next to their input; `form` holds the auth failure (wrong user/password), which isn't specific to one field.
  const [errors, setErrors] = useState<{ userId?: string; password?: string; form?: ReactNode }>(
    {},
  );
  const [busy, setBusy] = useState(false);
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
    if (!userId.trim()) next.userId = S.common.requiredField;
    if (!password) next.password = S.common.requiredField;
    if (next.userId || next.password) {
      setErrors(next);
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
    // relative + overflow-hidden: the circuit-trace background fills this page and clips lines that go out
    // of bounds; the form area uses relative positioning to sit above the background (otherwise the
    // absolutely positioned SVG would render in front of the static content).
    <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-background p-4 pt-[calc(var(--window-band-height,0px)+1rem)]">
      <LoginCircuit />
      {/* Language / theme settings: compact segmented controls in the top-right corner (stacked on
          narrow screens so they do not compete with the form for width). */}
      <div className="absolute end-4 top-[calc(var(--window-band-height,0px)+1rem)] flex flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-2">
        <Segmented
          size="sm"
          aria-label={S.settings.language}
          value={lang}
          onValueChange={(value) => setLang(value as LangPref)}
        >
          {langOptions.map((option) => (
            <SegmentedItem key={option.value} value={option.value}>
              {option.label}
            </SegmentedItem>
          ))}
        </Segmented>
        <Segmented
          size="sm"
          aria-label={S.settings.colorMode}
          value={mode}
          onValueChange={(value) => setMode(value as ThemeMode)}
        >
          {themeOptions.map((option) => (
            <SegmentedItem key={option.value} value={option.value}>
              {option.label}
            </SegmentedItem>
          ))}
        </Segmented>
      </div>
      <div className="anim-rise relative w-full max-w-sm">
        {/* Brand penguin logo (part of the form area, not background graphics, so it doesn't clash with the trace animation) */}
        <PenguinLogo src={PENGUIN_LOGO_URL} className="mx-auto mb-3 h-16 w-16 rounded-2xl" />
        <h1 className="mb-6 text-center text-2xl font-semibold tracking-tight">{S.appName}</h1>

        <Card>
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
                  {errors.userId && <FieldError>{errors.userId}</FieldError>}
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
                  {errors.password && <FieldError>{errors.password}</FieldError>}
                </Field>
                {errors.form && (
                  <Alert variant="destructive">
                    <CircleAlertIcon />
                    <AlertDescription>{errors.form}</AlertDescription>
                  </Alert>
                )}
                <Button type="submit" size="lg" className="w-full" disabled={busy}>
                  {busy && <Spinner />}
                  {S.auth.login}
                </Button>
              </FieldGroup>
            </form>

            <p className="mt-4 text-center text-xs text-muted-foreground">
              {S.auth.defaultAdminNote}
            </p>
            <p className="mt-1.5 text-center text-xs text-muted-foreground">
              {S.auth.forgotAdminNote}
            </p>
          </CardContent>
        </Card>
      </div>
      {/* Over the form, never instead of it: the link is one way in and the password form is the
          other, so the dialog explains and steps aside. */}
      <Dialog open={noticeOpen} onOpenChange={setNoticeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{S.auth.claimFailedTitle}</DialogTitle>
            <DialogDescription>
              {claimFailure === "desktop" ? S.auth.claimFailedDesktop : S.auth.claimFailedServer}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setNoticeOpen(false)}>{S.common.gotIt}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
