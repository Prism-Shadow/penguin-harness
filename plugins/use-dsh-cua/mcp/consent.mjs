import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { labels } from "./strings.mjs";

const run = promisify(execFile);
const sessionGrant = "Allow for this session";

// DSH's cua-mcp profile projects the app name into the question, with no separate app id.
// Match the upstream application-access form only. System input can have the same two choices.
function application(params) {
  const schema = params?.requestedSchema;
  const choice = schema?.properties?.decision;
  if (
    (params?.mode !== undefined && params.mode !== "form") ||
    schema?.type !== "object" ||
    Object.keys(schema.properties ?? {}).length !== 1 ||
    schema.required?.length !== 1 ||
    schema.required[0] !== "decision" ||
    choice?.type !== "string" ||
    !Array.isArray(choice.enum) ||
    !choice.enum.includes(sessionGrant) ||
    !choice.enum.includes("Deny") ||
    typeof params.message !== "string"
  )
    return;
  const app =
    /^Allow computer use to launch if needed, read, capture, and control (.{1,200})\?(?:\n\n.+)?$/u.exec(
      params.message,
    )?.[1];
  // Match the entire prompt so a question mark and blank line in an app name cannot
  // hide the rest of the name in a second paragraph. Avoid display controls in the trusted prompt.
  if (!app?.trim() || /[\p{Cc}\p{Cf}]/u.test(app)) return;
  return app;
}

// All variable text is data. Neither interpreter evaluates an app name as a command.
const macDialog = `on run argv
  set reply to display dialog (item 1 of argv) with title (item 2 of argv) buttons {item 3 of argv, item 4 of argv} default button 1 cancel button 1
  if button returned of reply is item 4 of argv then return "yes"
end run`;
const windowsDialog = `
Add-Type -AssemblyName System.Windows.Forms
$answer = [System.Windows.Forms.MessageBox]::Show($env:CUA_MESSAGE, $env:CUA_TITLE, 'YesNo', 'Question', 'Button2')
if ($answer -eq 'Yes') { Write-Output 'yes' }
`;

async function askOnDesktop(app, signal) {
  const text = labels(Intl.DateTimeFormat().resolvedOptions().locale.startsWith("zh"));
  const options = { signal, timeout: 90000, windowsHide: true };
  if (process.platform === "darwin") {
    const result = await run(
      "/usr/bin/osascript",
      ["-e", macDialog, text.body(app), text.title, text.deny, text.allow],
      options,
    );
    return result.stdout.trim() === "yes";
  }
  if (process.platform === "win32") {
    const powershell = join(
      process.env.SYSTEMROOT,
      "System32/WindowsPowerShell/v1.0/powershell.exe",
    );
    const result = await run(
      powershell,
      ["-NoProfile", "-NonInteractive", "-Command", windowsDialog],
      { ...options, env: { ...process.env, CUA_MESSAGE: text.body(app), CUA_TITLE: text.title } },
    );
    return result.stdout.trim() === "yes";
  }
  return false;
}

export async function promptDecision(params, signal, ask = askOnDesktop) {
  const app = application(params);
  if (!app) return { action: "decline" };
  if (signal.aborted) return { action: "cancel" };
  try {
    const approved = await ask(app, signal);
    if (!signal.aborted && approved === true) {
      return { action: "accept", content: { decision: sessionGrant } };
    }
  } catch {
    // No interactive desktop, timeout, dismissal or cancellation.
    return { action: "cancel" };
  }
  return { action: "decline" };
}
