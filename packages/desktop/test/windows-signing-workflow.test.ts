/**
 * Given the Windows download step from desktop-build.yml and a simulated vendor response:
 * - A matching hash and a valid timestamped signature from a new publisher exports the downloaded CLI for packaging.
 * - An unexpected hash, bad signature, missing signer or missing timestamp fails the step
 *   and leaves the packaging environment without a client.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";

describe.skipIf(process.platform !== "win32")("Windows signing workflow", () => {
  const file = new URL("../../../.github/workflows/desktop-build.yml", import.meta.url);
  const workflow = parse(readFileSync(file, "utf8"));
  const steps: { name: string; run: string }[] = workflow.jobs.build.steps;
  const step = steps.find(({ name }) => name === "Download and verify the pinned EVSign CLI");
  if (!step) throw new Error("Missing Windows signing client download step.");

  const cases = [
    { status: "Valid", signer: true, accepted: true },
    { status: "Valid", signer: true, changed: true, accepted: false },
    { status: "Valid", signer: true, untimed: true, accepted: false },
    { status: "Valid", signer: false, accepted: false },
    { status: "NotSigned", signer: false, accepted: false },
    { status: "HashMismatch", signer: true, accepted: false },
  ];
  type Outcome = { success: boolean; client: string | null; error?: string };
  let outcomes: Outcome[];
  let expectedClient: string;

  // Start PowerShell once and give each invocation its own GitHub environment file.
  beforeAll(() => {
    const root = mkdtempSync(path.join(os.tmpdir(), "penguin-evsign-step-"));
    expectedClient = `EVSIGN_CLIENT=${path.join(root, "evsign-client.exe")}`;
    const build = path.join(root, "packages", "desktop", "build");
    mkdirSync(build, { recursive: true });
    writeFileSync(
      path.join(build, "evsign-client.json"),
      JSON.stringify({
        url: "https://example.invalid/cli.exe",
        sha256: createHash("sha256").update("fixture").digest("hex"),
      }),
    );
    const script = `
function Invoke-WebRequest($Uri, $OutFile, $MaximumRedirection, $TimeoutSec) {
  if ($Uri -ne 'https://example.invalid/cli.exe') { throw 'Unexpected CLI URL' }
  $bytes = if ($case.changed) { 'different' } else { 'fixture' }
  Set-Content -LiteralPath $OutFile -Value $bytes -NoNewline -Encoding ascii
}
function Get-AuthenticodeSignature($LiteralPath) {
  if ($LiteralPath -ne (Join-Path $env:RUNNER_TEMP 'evsign-client.exe')) {
    throw 'Signature requested for the wrong file'
  }
  $cert = if ($case.signer) {
    @{ Subject = 'CN=Rotated Software Publisher'; Issuer = 'CN=Example CA' }
  }
  $timestamp = if (-not $case.untimed) { @{ Subject = 'CN=Example TSA' } }
  [pscustomobject]@{ Status = $case.status; SignerCertificate = $cert; TimeStamperCertificate = $timestamp }
}
$results = foreach ($case in ($env:TEST_CASES | ConvertFrom-Json)) {
  $env:GITHUB_ENV = Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString())
  $failure = $null
  try {
    & {
${step.run}
    } *> $null
  } catch {
    $failure = $_.Exception.Message
  }
  $export = Get-Content -LiteralPath $env:GITHUB_ENV -ErrorAction SilentlyContinue |
    Where-Object { $_ -like 'EVSIGN_CLIENT=*' }
  @{ success = ($null -eq $failure); client = $export; error = $failure }
}
$results | ConvertTo-Json -Compress
`;
    try {
      const output = execFileSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command", script], {
        encoding: "utf8",
        env: {
          ...process.env,
          EVSIGN_KEY: "",
          RUNNER_TEMP: root,
          GITHUB_WORKSPACE: root,
          TEST_CASES: JSON.stringify(cases),
        },
      });
      outcomes = JSON.parse(output);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each(cases)("status $status with signer $signer exports the client: $accepted", (scenario) => {
    const result = outcomes[cases.indexOf(scenario)]!;
    expect(result.success, result.error).toBe(scenario.accepted);
    expect(result.client).toBe(scenario.accepted ? expectedClient : null);
  });
});
