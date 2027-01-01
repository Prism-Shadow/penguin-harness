/**
 * Router: home, blog list, blog post, download, the hub's Plugins, Benchmarks and Leaderboards
 * (each a list and a detail page) and the AMSP page inside a shared Nav/Footer layout. basename comes from Vite's BASE_URL so the site works under the GitHub Pages
 * project subpath; a route change scrolls to the top or to its hash target
 * (useRouteScroll — e.g. /#quickstart after leaving the blog, or a blog TOC entry), except that
 * Back to a hub list returns to where the list was left (useListReturn, lib/hub/back.ts).
 *
 * Routes that load on demand: the post page carries the Markdown renderer, the AMSP page its
 * player, scripted runs and code samples, and the hub pages the build's plugin, benchmark and
 * leaderboard records, none of which the other pages use.
 */
import { lazy, Suspense, useEffect } from "react";
import type { ComponentType } from "react";
import {
  BrowserRouter,
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigationType,
  useParams,
} from "react-router";
import { SiteNav, useRouteScroll, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { SiteLinkProps } from "@prismshadow/penguin-ui/site";
import { DOCS_URL, GALLERY_URL } from "./lib/links";
import { useRouteCanonical } from "./lib/document-meta";
import { useListReturn } from "./lib/hub/back";
import { AnnouncementBar } from "./components/announcement-bar";
import { Footer } from "./components/footer";
import { NeonBackground } from "./components/neon-bg";
import { PostPending } from "./components/post-pending";
import { BootLeaves } from "./lib/boot";

function routeLink({ href, ...props }: SiteLinkProps) {
  return <Link to={href} {...props} />;
}

const AmspPage = lazy(() =>
  import("./pages/amsp").then((module) => ({ default: module.AmspPage })),
);

/** The hub pages: each list page and each detail page is a chunk of its own. */
const routePage = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((module) => ({ default: module[name] })));
const HomePage = routePage(() => import("./pages/home"), "HomePage");
const BlogListPage = routePage(() => import("./pages/blog-list"), "BlogListPage");
const DownloadPage = routePage(() => import("./pages/download"), "DownloadPage");
const PluginsPage = routePage(() => import("./pages/hub/plugins"), "PluginsPage");
const PluginPage = routePage(() => import("./pages/hub/plugin"), "PluginPage");
const BenchmarksPage = routePage(() => import("./pages/hub/benchmarks"), "BenchmarksPage");
const BenchmarkPage = routePage(() => import("./pages/hub/benchmark"), "BenchmarkPage");
const LeaderboardsPage = routePage(() => import("./pages/hub/leaderboards"), "LeaderboardsPage");
const LeaderboardPage = routePage(() => import("./pages/hub/leaderboard"), "LeaderboardPage");
const MapPage = routePage(() => import("./pages/map/map-page"), "MapPage");
const RfcsPage = routePage(() => import("./pages/rfcs"), "RfcsPage");
const RfcDocPage = routePage(() => import("./pages/rfc-doc"), "RfcDocPage");

const BlogPostPage = lazy(() =>
  import("./pages/blog-post").then((page) => ({ default: page.BlogPostPage })),
);

/**
 * A post's route. Its body starts downloading beside the page's code instead of after it; the
 * main column holds a screen of empty space until both are in, and the page then shows header
 * and body together.
 */
function BlogPostRoute() {
  const { slug = "" } = useParams();
  const { locale } = useSiteLocale();
  useEffect(() => {
    // A chunk that fails to load reloads the page (main.tsx): nothing to handle here.
    void import("./lib/blog")
      .then(({ getPost, loadPostBody }) => {
        const post = getPost(slug, locale);
        if (post) return loadPostBody(post);
      })
      .catch(() => undefined);
  }, [slug, locale]);
  return (
    <Suspense fallback={<PostPending />}>
      <BlogPostPage />
      <BootLeaves />
    </Suspense>
  );
}

/**
 * Deep links into a sibling SPA (the docs, the gallery) that missed a real file (e.g. an
 * unknown slug) land on the site-root 404.html, which boots this landing SPA. Hand them
 * to that site's index — unless we are already there (landing dev serves index.html for
 * every path, so redirecting to the same URL would reload forever).
 */
function SiblingRedirect({ url }: { url: string }) {
  const target = new URL(url, window.location.origin).pathname;
  if (window.location.pathname !== target) {
    window.location.replace(target);
    return null;
  }
  return <Navigate to="/" replace />;
}

function Layout() {
  const location = useLocation();
  const navigationType = useNavigationType();
  useRouteCanonical(location.pathname);
  // On the Harness Map a chosen scenario is in the address; the page stays where it is.
  const onMap = /^\/map(\/|$)/.test(location.pathname);
  useRouteScroll(onMap ? { ...location, key: `map${location.hash}` } : location);
  // After the route scroll: Back to a hub list puts it where the visitor left it.
  useListReturn(location, navigationType);

  return (
    <div className="relative flex min-h-full flex-col">
      {/* The home page draws scenes of its own; a colour drifting behind them blurs both. */}
      {!onMap && location.pathname !== "/" && !location.pathname.startsWith("/rfcs") && (
        <NeonBackground />
      )}
      <AnnouncementBar />
      <SiteNav
        siteRoot={import.meta.env.BASE_URL}
        pathname={location.pathname}
        renderLink={routeLink}
      />
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

export function AppRouter() {
  const basename = import.meta.env.BASE_URL.replace(/\/+$/, "") || "/";
  return (
    <BrowserRouter basename={basename}>
      <Routes>
        <Route element={<Layout />}>
          <Route
            index
            element={
              <Suspense fallback={<PostPending />}>
                <HomePage />
              </Suspense>
            }
          />
          <Route path="/blog/:slug" element={<BlogPostRoute />} />
          {(
            [
              ["/blog", BlogListPage],
              ["/download", DownloadPage],
              ["/plugins", PluginsPage],
              ["/plugins/:id", PluginPage],
              ["/benchmarks", BenchmarksPage],
              ["/benchmarks/:id", BenchmarkPage],
              ["/leaderboards", LeaderboardsPage],
              ["/leaderboards/:id", LeaderboardPage],
              ["/map", MapPage],
              ["/map/*", MapPage],
              ["/rfcs", RfcsPage],
              ["/rfcs/:id", RfcDocPage],
            ] as const
          ).map(([path, Page]) => (
            <Route
              key={path}
              path={path}
              element={
                <Suspense fallback={<PostPending />}>
                  <Page />
                  <BootLeaves />
                </Suspense>
              }
            />
          ))}
          <Route
            path="/amsp"
            element={
              // A screen of empty space while the chunk loads, as for a post.
              <Suspense fallback={<PostPending />}>
                <AmspPage />
                <BootLeaves />
              </Suspense>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
        {/* Outside Layout: pure redirects, no nav/footer flash. */}
        <Route path="/docs/*" element={<SiblingRedirect url={DOCS_URL} />} />
        <Route path="/gallery/*" element={<SiblingRedirect url={GALLERY_URL} />} />
      </Routes>
    </BrowserRouter>
  );
}
