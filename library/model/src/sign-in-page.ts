/**
 * The page the browser ends on after a sign-in at a model provider: it worked, or why not. The
 * system's browser opens it, which holds nothing of the Web App's, so its language is the
 * browser's and its look the app's own in the system's light or dark. No script runs on it.
 */
import { SIGN_IN_DONE_BODY, SIGN_IN_FAILED_BODY, SIGN_IN_STYLE } from "./sign-in-page.generated.js";

const WORDS = {
  en: {
    done: "Back to PenguinHarness",
    doneText: "It finishes the sign-in there. You can close this tab.",
    failed: "The sign-in didn’t work",
    incomplete: "This link is incomplete. Start the sign-in again in PenguinHarness.",
    model_oauth_flow_not_found: "It took too long or was closed. Start it again in PenguinHarness.",
    model_oauth_flow_used: "This link was used already. Start the sign-in again in PenguinHarness.",
    other: "Start the sign-in again in PenguinHarness.",
  },
  zh: {
    done: "回到 PenguinHarness",
    doneText: "登录会在那里完成，可以关闭此标签页。",
    failed: "登录没有成功",
    incomplete: "这个链接不完整，请在 PenguinHarness 中重新登录。",
    model_oauth_flow_not_found: "等待太久或登录已关闭，请在 PenguinHarness 中重新登录。",
    model_oauth_flow_used: "这个链接已经用过，请在 PenguinHarness 中重新登录。",
    other: "请在 PenguinHarness 中重新登录。",
  },
} as const;

/** `outcome`: "done", "incomplete", or the code of the service's refusal. */
export function signInPage(outcome: string, acceptLanguage: string | undefined): string {
  const zh = /^\s*zh\b/i.test(acceptLanguage ?? "");
  const words = WORDS[zh ? "zh" : "en"];
  const ok = outcome === "done";
  const title = ok ? words.done : words.failed;
  const text = ok
    ? words.doneText
    : outcome === "incomplete" ||
        outcome === "model_oauth_flow_not_found" ||
        outcome === "model_oauth_flow_used"
      ? words[outcome]
      : words.other;
  const body = (ok ? SIGN_IN_DONE_BODY : SIGN_IN_FAILED_BODY)
    .replace("{{title}}", title)
    .replace("{{text}}", text);
  return `<!doctype html>
<html class="h-full" lang="${zh ? "zh-CN" : "en"}" data-theme="modern" data-theme-base="modern">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>${SIGN_IN_STYLE}</style>
</head>
<body class="style-penguin h-full">${body}</body>
</html>
`;
}
