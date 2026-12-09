import { Link } from "react-router"
import { buttonVariants } from "@prismshadow/penguin-kit"

import { HomeCards } from "../cards"
import { PageHero } from "../site/page-hero"
import { usePrefs } from "../site/prefs"
import { strings } from "../site/strings"

export function HomePage() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <div className="flex flex-1 flex-col">
      <PageHero
        title={t.heroTitle}
        lead={t.heroLead}
        actions={
          <>
            <Link to="/docs" className={buttonVariants()}>
              {t.heroPrimary}
            </Link>
            <Link to="/docs/components" className={buttonVariants({ variant: "secondary" })}>
              {t.heroSecondary}
            </Link>
          </>
        }
      />
      <section className="mx-auto w-full max-w-[1400px] px-4 pb-20 md:px-6">
        <HomeCards />
      </section>
    </div>
  )
}
