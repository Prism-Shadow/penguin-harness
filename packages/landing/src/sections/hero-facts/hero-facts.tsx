/**
 * What the opening says besides the headline and the figures: three facts about the product, and
 * the vendors and gateways whose models it runs. One line on a laptop. A vendor also in the adapters picture is drawn by the
 * same mark.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { ProviderLogo } from "../../../../ui/src/components/icons/logos/provider-logo";
import { ExternalLink, ExternalLinkScope } from "../../components/external-link";
import { ExternalLinkIcon } from "../../components/icons";
import { MMSP_URL } from "../../lib/links";
import { ModelMark } from "../adapters/logos";
import type { ModelVendor } from "../adapters/run";
import { heroFactsStrings } from "./strings";

/** In the order they are drawn: a vendor's `model` mark, or a gateway's `gateway` logo. */
const PROVIDERS: readonly ({ name: string; href: string } & (
  { model: ModelVendor } | { gateway: string }
))[] = [
  { gateway: "tokendance", name: "TokenDance", href: "https://tokendance.space" },
  { model: "openai", name: "OpenAI", href: "https://openai.com" },
  { model: "anthropic", name: "Anthropic", href: "https://www.anthropic.com" },
  { model: "google", name: "Gemini", href: "https://deepmind.google/models/gemini/" },
  { model: "deepseek", name: "DeepSeek", href: "https://www.deepseek.com" },
  { model: "zhipu", name: "Z.ai", href: "https://z.ai" },
  { model: "moonshot", name: "Moonshot", href: "https://www.moonshot.cn" },
  { model: "qwen", name: "Qwen", href: "https://qwen.ai" },
  { gateway: "openrouter", name: "OpenRouter", href: "https://openrouter.ai" },
  { gateway: "opencode-go", name: "OpenCode", href: "https://opencode.ai" },
];

export function HeroFacts({ className = "" }: { className?: string }) {
  const { locale } = useSiteLocale();
  const s = heroFactsStrings(locale);
  return (
    <div
      data-quiet
      className={`flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[0.8125rem] leading-5 sm:text-sm text-gray-500 dark:text-gray-400 ${className}`}
    >
      <ul className="flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 sm:gap-x-5">
        {[s.platforms, s.license, s.first].map(({ value, label }) => (
          <li key={value} className="whitespace-nowrap">
            <span className="font-medium text-gray-900 dark:text-gray-100">{value}</span>
            {label && <span className="ml-1.5 hidden xl:inline">{label}</span>}
          </li>
        ))}
      </ul>
      <ExternalLinkScope>
        <div className="flex items-center justify-center gap-x-3">
          <ul aria-label={s.models} className="flex items-center gap-x-0.5">
            {PROVIDERS.map((provider) => (
              <li key={provider.name}>
                <ExternalLink
                  href={provider.href}
                  aria-label={provider.name}
                  title={provider.name}
                  className="inline-flex rounded-md p-1 text-gray-800 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800 [&>svg]:h-5 [&>svg]:w-5"
                >
                  {"model" in provider ? (
                    <ModelMark model={provider.model} />
                  ) : (
                    <ProviderLogo provider={provider.gateway} />
                  )}
                </ExternalLink>
              </li>
            ))}
          </ul>
          <ExternalLink
            href={`${MMSP_URL}${locale === "zh" ? "zh/" : ""}models/`}
            className="hidden items-center gap-1 underline-offset-4 transition-colors hover:text-gray-900 hover:underline sm:inline-flex dark:hover:text-gray-100"
          >
            {s.more}
            <ExternalLinkIcon className="h-3 w-3" />
          </ExternalLink>
        </div>
      </ExternalLinkScope>
    </div>
  );
}
