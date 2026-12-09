import { Link } from "react-router"
import { Button } from "@prismshadow/penguin-kit"

import { HomeCards } from "../cards"
import { usePrefs } from "../site/prefs"
import { strings } from "../site/strings"

export function HomePage() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <div className="flex flex-1 flex-col">
      <section className="mx-auto w-full max-w-[1400px] px-4 pt-14 pb-10 md:px-6 md:pt-20">
        <h1 className="font-heading max-w-3xl text-4xl leading-[1.1] font-semibold tracking-tight text-balance [word-break:keep-all] md:text-5xl md:tracking-tighter">
          {t.heroTitle}
        </h1>
        <p className="text-muted-foreground mt-4 max-w-2xl text-base text-pretty md:text-lg">{t.heroLead}</p>
        <div className="mt-7 flex flex-wrap gap-2">
          <Button size="lg" nativeButton={false} render={<Link to="/docs" />}>
            {t.heroPrimary}
          </Button>
          <Button size="lg" variant="outline" nativeButton={false} render={<Link to="/docs/components" />}>
            {t.heroSecondary}
          </Button>
        </div>
      </section>
      <section className="mx-auto w-full max-w-[1400px] px-4 pb-20 md:px-6">
        <HomeCards />
      </section>
    </div>
  )
}
