/** The landing page's footer columns in the shared site footer. */
import { Link } from "react-router";
import { SiteFooter, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { SiteLinkProps } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import logoOnLight from "../../../../assets/logo/penguinharness-icon-on-light.svg";
import {
  DISCORD_URL,
  DOCS_URL,
  galleryUrl,
  LICENSE_URL,
  RELEASES_URL,
  REPO_URL,
  WECHAT_GROUP_URL,
  X_URL,
} from "../lib/links";

function routeLink({ href, ...props }: SiteLinkProps) {
  return <Link to={href} {...props} />;
}

export function Footer() {
  const { locale } = useSiteLocale();
  return (
    <SiteFooter
      brand={{
        name: S.siteName,
        logo: `${import.meta.env.BASE_URL}penguin-logo.svg`,
        logoOnLight,
        tagline: S.footer.tagline,
      }}
      columns={[
        {
          title: S.footer.product,
          links: [
            { id: "cases", href: "/#cases", label: S.footer.cases, render: routeLink },
            { id: "blog", href: "/blog", label: S.footer.blog, render: routeLink },
            { id: "download", href: "/download", label: S.nav.download, render: routeLink },
            { id: "amsp", href: "/amsp", label: S.nav.amsp, render: routeLink },
          ],
        },
        {
          title: S.footer.resources,
          links: [
            { id: "repo", href: REPO_URL, label: S.footer.repo, external: true },
            { id: "docs", href: DOCS_URL, label: S.footer.docs },
            { id: "map", href: "/map", label: S.nav.map, render: routeLink },
            { id: "gallery", href: galleryUrl(locale), label: S.nav.gallery },
            { id: "releases", href: RELEASES_URL, label: S.footer.releases, external: true },
            { id: "license", href: LICENSE_URL, label: S.footer.license, external: true },
          ],
        },
        {
          title: S.footer.community,
          links: [
            { id: "discord", href: DISCORD_URL, label: "Discord", external: true },
            { id: "x", href: X_URL, label: "X", external: true },
            { id: "wechat", href: WECHAT_GROUP_URL, label: S.footer.wechat, external: true },
          ],
        },
      ]}
      copyright={S.footer.copyright}
    />
  );
}
