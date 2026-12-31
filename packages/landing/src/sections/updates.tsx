/** The newest product-news and practice posts from the blog index, and the way to all of them. */
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { formatPostDate, latestPosts } from "../lib/blog";
import { ArrowRightIcon } from "../components/icons";
import { Section } from "../components/section";

const SHOWN = 4;

export function Updates() {
  const { locale } = useSiteLocale();
  const posts = latestPosts(locale, SHOWN);
  if (posts.length === 0) return null;
  return (
    <Section id="updates" title={S.updates.title} lead={S.updates.lead}>
      <ul className="border-b border-gray-200 dark:border-gray-800">
        {posts.map((post) => (
          <li key={post.slug} className="border-t border-gray-200 dark:border-gray-800">
            <Link
              to={`/blog/${post.slug}`}
              className="group grid gap-x-8 gap-y-1 py-4 md:grid-cols-[8rem_7rem_minmax(0,1fr)_auto] md:items-baseline"
            >
              <time
                dateTime={post.date}
                className="font-mono text-xs text-gray-500 dark:text-gray-400"
              >
                {post.date}
                <span className="sr-only"> ({formatPostDate(post.date, locale)})</span>
              </time>
              <span className="hidden text-sm text-gray-500 md:block dark:text-gray-400">
                {S.blog[post.category]}
              </span>
              <h3 className="text-base leading-snug font-medium text-pretty transition-colors group-hover:text-brand-700 dark:group-hover:text-brand-300">
                {post.title}
              </h3>
              <ArrowRightIcon className="hidden h-4 w-4 self-center text-gray-400 transition-colors group-hover:text-brand-600 md:block dark:group-hover:text-brand-300" />
            </Link>
          </li>
        ))}
      </ul>
      <Link
        to="/blog"
        className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-600 dark:text-brand-300 dark:hover:text-brand-200"
      >
        {S.updates.all}
        <ArrowRightIcon className="h-3.5 w-3.5" />
      </Link>
    </Section>
  );
}
