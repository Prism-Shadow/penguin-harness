/**
 * The close, as the film's end card: the mark and the name, the claim, the line from a tool to a
 * personal OS, the formula, the repository with its stars and the systems it installs on, the
 * page's three actions (download, quick start, docs), and the film's last line.
 */
import { Link } from "react-router";
import { GitHubIcon, SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { DOCS_URL, REPO_URL } from "../lib/links";
import { Section } from "../components/section";
import { DownloadIcon, LinuxIcon, MacOSIcon, WindowsIcon } from "../components/icons";

/** The repository as the film writes it: its address without the scheme. */
const REPO_LABEL = REPO_URL.replace(/^https:\/\//, "");
/** The film's star figure. */
const STARS = "3000+";

export function Cta() {
  const c = S.cta;
  const secondary =
    "inline-flex h-11 items-center rounded-lg border border-gray-200 bg-white px-5 text-sm font-medium text-gray-900 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800";
  const formula = ["Super Harness", "=", "OS", "+", "Agent", "+", c.evolution];
  const systems = [
    { name: S.install.macos, Icon: MacOSIcon },
    { name: S.install.windows, Icon: WindowsIcon },
    { name: S.install.linux, Icon: LinuxIcon },
  ];
  return (
    <Section>
      <div className="story-end">
        <p className="end-brand">
          <img src={`${import.meta.env.BASE_URL}penguin-logo.svg`} alt="" width={48} height={48} />
          <span>PenguinHarness</span>
        </p>
        <h2 className="end-claim">{c.title}</h2>
        <p className="end-lead">{c.lead}</p>
        <p className="end-formula">
          {formula.map((term, i) => (
            <span key={`${term}-${i}`} data-operator={i % 2 === 1 || undefined}>
              {term}
            </span>
          ))}
        </p>
        <p className="end-repo">
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="end-repo-link">
            <GitHubIcon className="h-5 w-5" />
            {REPO_LABEL}
          </a>
          <span className="end-stars">
            <SiteGlyph name="star" width={16} height={16} fill="currentColor" aria-hidden="true" />
            <strong>{STARS}</strong>
            {c.stars}
          </span>
        </p>
        <ul className="end-systems">
          {systems.map(({ name, Icon }) => (
            <li key={name}>
              <Icon className="h-4 w-4" />
              {name}
            </li>
          ))}
        </ul>
        <div className="end-actions">
          <Link
            to="/download"
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-gray-900 px-5 text-sm font-medium text-white transition-colors hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
          >
            <DownloadIcon className="h-4 w-4" />
            {c.download}
          </Link>
          <Link to="/#quickstart" className={secondary}>
            {c.quickstart}
          </Link>
          <a href={DOCS_URL} className={secondary}>
            {c.docs}
          </a>
        </div>
        <p className="end-closing">{c.closing}</p>
      </div>
    </Section>
  );
}
