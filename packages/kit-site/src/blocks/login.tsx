import * as React from "react"
import { LanguagesIcon, SunMoonIcon } from "lucide-react"

import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyButton,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  PasswordInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "Sign-in page",
    zh: "登录页",
  },
  category: "auth",
  featured: true,
  height: 680,
  replaces: "The Web App's sign-in page (packages/web/src/pages/login.tsx)",
}

const resetCommand = "penguin server reset-admin-password"

const copy = {
  en: {
    title: "Sign in",
    username: "Username",
    password: "Password",
    noUsername: "Enter your username.",
    noPassword: "Enter your password.",
    forgot: "Forgot the admin password? Stop the server, then run:",
    copy: "Copy command",
    language: "Language",
    mode: "Mode",
    modes: { light: "Light", dark: "Dark", system: "Follow system" },
  },
  zh: {
    title: "登录",
    username: "用户名",
    password: "密码",
    noUsername: "请输入用户名。",
    noPassword: "请输入密码。",
    forgot: "忘记管理员密码？停止服务后执行：",
    copy: "复制命令",
    language: "语言",
    mode: "明暗模式",
    modes: { light: "浅色", dark: "深色", system: "跟随系统" },
  },
}

export default function LoginBlock() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const username = React.useRef<HTMLInputElement>(null)
  const password = React.useRef<HTMLInputElement>(null)
  const [missing, setMissing] = React.useState({ username: false, password: false })

  /** An empty field says so under itself, and the first one takes the caret. */
  function submit(event: React.FormEvent) {
    event.preventDefault()
    const next = { username: !username.current?.value.trim(), password: !password.current?.value }
    setMissing(next)
    if (next.username) username.current?.focus()
    else if (next.password) password.current?.focus()
  }

  return (
    // Held from the top, where it is in the middle at rest: an error then grows the card downward.
    <main className="flex min-h-svh flex-col items-center gap-6 p-6 pt-[max(1.5rem,calc(50svh-var(--spacing)*55))]">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div lang="en" className="flex items-center gap-2 self-center font-medium">
          <img src="/penguin-logo.svg" alt="" className="size-6 rounded-md" />
          PenguinHarness
        </div>
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl font-semibold">
              <h1>{t.title}</h1>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form noValidate onSubmit={submit}>
              <FieldGroup>
                <Field data-invalid={missing.username || undefined}>
                  <FieldLabel htmlFor="login-username">{t.username}</FieldLabel>
                  <Input
                    id="login-username"
                    ref={username}
                    required
                    autoComplete="username"
                    aria-invalid={missing.username || undefined}
                    onChange={() => setMissing({ ...missing, username: false })}
                  />
                  <FieldError>{missing.username ? t.noUsername : null}</FieldError>
                </Field>
                <Field data-invalid={missing.password || undefined}>
                  <FieldLabel htmlFor="login-password">{t.password}</FieldLabel>
                  <PasswordInput
                    id="login-password"
                    ref={password}
                    required
                    autoComplete="current-password"
                    aria-invalid={missing.password || undefined}
                    onChange={() => setMissing({ ...missing, password: false })}
                  />
                  <FieldError>{missing.password ? t.noPassword : null}</FieldError>
                </Field>
                <Field>
                  <Button type="submit">{t.title}</Button>
                </Field>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
        <FieldDescription className="text-center">
          {t.forgot}
          <span className="flex items-center justify-center gap-1">
            <code className="min-w-0 font-mono text-xs text-foreground">{resetCommand}</code>
            <CopyButton value={resetCommand} aria-label={t.copy} size="icon-xs" />
          </span>
        </FieldDescription>
      </div>
      {/* Before anybody is signed in, these two belong to the browser. */}
      <div className="flex flex-wrap justify-center gap-2">
        <Choice
          icon={<LanguagesIcon />}
          label={t.language}
          defaultValue={lang}
          items={[
            { value: "en", label: "English" },
            { value: "zh", label: "中文" },
            { value: "system", label: t.modes.system },
          ]}
        />
        <Choice
          icon={<SunMoonIcon />}
          label={t.mode}
          defaultValue="system"
          items={Object.entries(t.modes).map(([value, label]) => ({ value, label }))}
        />
      </div>
    </main>
  )
}

function Choice({ icon, label, items, defaultValue }: { icon: React.ReactNode; label: string; items: { value: string; label: string }[]; defaultValue: string }) {
  return (
    <Select items={items} defaultValue={defaultValue}>
      <SelectTrigger size="sm" aria-label={label}>
        {icon}
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
