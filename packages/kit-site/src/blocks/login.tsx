import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  Input,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "A sign-in page: one card on a muted page, with the logo above it",
    zh: "登录页：浅灰底上的一张卡片，上方是标志",
  },
  category: "auth",
  featured: true,
  height: 680,
  replaces: "LobeHub dashboard: AuthLayout, AuthTools",
}

const copy = {
  en: {
    title: "Welcome back",
    lead: "Sign in to reach your sessions and machines.",
    email: "Email",
    password: "Password",
    forgot: "Forgot your password?",
    signIn: "Sign in",
    or: "Or continue with",
    github: "Continue with GitHub",
    noAccount: "No account yet?",
    create: "Create one",
    terms: "By signing in you agree to the Terms of Service and the Privacy Policy.",
  },
  zh: {
    title: "欢迎回来",
    lead: "登录后回到你的会话和机器。",
    email: "邮箱",
    password: "密码",
    forgot: "忘记密码？",
    signIn: "登录",
    or: "或使用以下方式",
    github: "使用 GitHub 继续",
    noAccount: "还没有账号？",
    create: "创建一个",
    terms: "登录即表示你同意服务条款和隐私政策。",
  },
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57L9 21.07c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.08-.74.09-.73.09-.73 1.2.09 1.83 1.24 1.83 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22l-.01 3.29c0 .32.21.69.82.57A12 12 0 0 0 12 .3" />
    </svg>
  )
}

export default function LoginBlock() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <main className="bg-muted flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <a href="#" lang="en" className="flex items-center gap-2 self-center font-medium">
          <img src="/penguin-logo.svg" alt="" className="size-6 rounded-md" />
          PenguinHarness
        </a>
        {/* login-03 spaces its one card at 24px, a step above the kit card default. */}
        <Card className="[--card-spacing:--spacing(6)]">
          <CardHeader className="text-center">
            <CardTitle className="text-xl font-semibold">
              <h1>{t.title}</h1>
            </CardTitle>
            <CardDescription>{t.lead}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => e.preventDefault()}>
              <FieldGroup>
                <Field>
                  <Button variant="outline" type="button">
                    <GitHubMark />
                    {t.github}
                  </Button>
                </Field>
                <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">{t.or}</FieldSeparator>
                <Field>
                  <FieldLabel htmlFor="login-email">{t.email}</FieldLabel>
                  <Input id="login-email" type="email" placeholder="you@example.com" required />
                </Field>
                <Field>
                  <div className="flex items-center">
                    <FieldLabel htmlFor="login-password">{t.password}</FieldLabel>
                    <a href="#" className="ms-auto text-sm underline-offset-4 hover:underline">
                      {t.forgot}
                    </a>
                  </div>
                  <Input id="login-password" type="password" required />
                </Field>
                <Field>
                  <Button type="submit">{t.signIn}</Button>
                  <FieldDescription className="text-center">
                    {t.noAccount}{" "}
                    <a href="#" className="underline underline-offset-4">
                      {t.create}
                    </a>
                  </FieldDescription>
                </Field>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
        <FieldDescription className="px-6 text-center">{t.terms}</FieldDescription>
      </div>
    </main>
  )
}
