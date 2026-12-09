import { ShieldCheckIcon } from "lucide-react"

import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  Input,
  Status,
  StatusDot,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "A sign-in page with the form on one side and the product on the other",
    zh: "登录页：一侧是表单，一侧是产品",
  },
  category: "auth",
  featured: true,
  height: 680,
  replaces: "LobeHub dashboard: AuthLayout, AuthTools",
}

const statuses = ["running", "pending", "success"] as const

const copy = {
  en: {
    title: "Sign in to your workspace",
    lead: "Enter your email to reach your sessions and machines.",
    email: "Email",
    password: "Password",
    forgot: "Forgot your password?",
    signIn: "Sign in",
    or: "Or continue with",
    github: "Continue with GitHub",
    noAccount: "No account yet?",
    create: "Create one",
    today: "Today",
    sessions: [
      { title: "Fix the flaky upload test", time: "now" },
      { title: "Migrate settings forms to Field", time: "12m" },
      { title: "Draft release notes for 0.3", time: "1h" },
    ],
    request: "build-box-02 wants to run a command",
    deny: "Deny",
    allow: "Allow once",
    quote: "“I stopped keeping four terminals open to watch my agents. Now I look up when one needs me.”",
    who: "Platform engineer, early user",
  },
  zh: {
    title: "登录你的工作区",
    lead: "输入邮箱，回到你的会话和机器。",
    email: "邮箱",
    password: "密码",
    forgot: "忘记密码？",
    signIn: "登录",
    or: "或使用以下方式",
    github: "使用 GitHub 继续",
    noAccount: "还没有账号？",
    create: "创建一个",
    today: "今天",
    sessions: [
      { title: "修复不稳定的上传测试", time: "刚刚" },
      { title: "把设置表单迁移到 Field", time: "12 分钟" },
      { title: "起草 0.3 版本说明", time: "1 小时" },
    ],
    request: "build-box-02 请求运行一条命令",
    deny: "拒绝",
    allow: "允许一次",
    quote: "“我不再开着四个终端盯着智能体了。现在只在有智能体需要我时才抬头看一眼。”",
    who: "平台工程师，早期用户",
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
    <main className="grid min-h-svh md:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <a href="#" className="flex items-center gap-2 self-center font-medium md:self-start">
          <img src="/penguin-logo.svg" alt="" className="size-6 rounded-md" />
          PenguinHarness
        </a>
        <div className="flex flex-1 items-center justify-center">
          <form className="w-full max-w-xs" onSubmit={(e) => e.preventDefault()}>
            <FieldGroup>
              <div className="flex flex-col items-center gap-1 text-center">
                <h1 className="font-heading text-2xl font-semibold">{t.title}</h1>
                <p className="text-muted-foreground text-sm text-balance">
                  {t.lead}
                </p>
              </div>
              <Field>
                <FieldLabel htmlFor="login-email">{t.email}</FieldLabel>
                <Input id="login-email" type="email" placeholder="you@example.com" required />
              </Field>
              <Field>
                <div className="flex items-center">
                  <FieldLabel htmlFor="login-password">{t.password}</FieldLabel>
                  <a href="#" className="ml-auto text-sm underline-offset-4 hover:underline">
                    {t.forgot}
                  </a>
                </div>
                <Input id="login-password" type="password" required />
              </Field>
              <Field>
                <Button type="submit">{t.signIn}</Button>
              </Field>
              <FieldSeparator>{t.or}</FieldSeparator>
              <Field>
                <Button variant="outline" type="button">
                  <GitHubMark />
                  {t.github}
                </Button>
                <FieldDescription className="text-center">
                  {t.noAccount}{" "}
                  <a href="#" className="underline underline-offset-4">
                    {t.create}
                  </a>
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
        </div>
      </div>
      {/* The product, drawn with its own parts at rest: what is waiting behind the sign-in. */}
      <aside className="bg-muted hidden flex-col gap-10 p-10 md:flex">
        <div aria-hidden className="flex flex-1 flex-col items-center justify-center gap-4">
          <Card size="sm" className="w-full max-w-sm shadow-sm">
            <CardHeader>
              <CardTitle>{t.today}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5">
              {t.sessions.map((s, i) => (
                <div key={s.title} className="flex items-center gap-2.5 text-sm">
                  <Status status={statuses[i]!}>
                    <StatusDot />
                  </Status>
                  <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  <span className="text-muted-foreground text-xs tabular-nums">{s.time}</span>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card size="sm" className="w-full max-w-sm shadow-md lg:translate-x-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheckIcon className="text-warning size-4 shrink-0" />
                {t.request}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <code className="bg-muted truncate rounded-md px-2 py-1.5 font-mono text-xs">git push origin fix/upload-test</code>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" tabIndex={-1}>
                  {t.deny}
                </Button>
                <Button size="sm" variant="secondary" tabIndex={-1}>
                  {t.allow}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
        <figure className="flex max-w-md flex-col gap-2">
          <blockquote className="font-heading text-lg leading-snug font-medium text-balance">
            {t.quote}
          </blockquote>
          <figcaption className="text-muted-foreground text-sm">{t.who}</figcaption>
        </figure>
      </aside>
    </main>
  )
}
