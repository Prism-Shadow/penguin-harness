# The page says so while PenguinHarness is out of reach

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `server`, `cli`, `web`

[中文版](2026-12-22-server-gone-is-said.zh.md)

When PenguinHarness is closed or restarted, one line under the page's header says that it can't be reached. It stays for as long as that is true and goes by itself, and nothing on the page moves when it comes or goes. Before, a message showed for a few seconds and then nothing on screen said that anything was wrong.

## Details

- The page keeps trying by itself, at most five seconds apart while it is on screen, and asks at once when the person comes back to it or presses Try now. After half a minute the line says what to do.
- A connection that is back within two seconds says nothing.
- Requests that fail only because PenguinHarness is out of reach show no message of their own while the line stands.
- An answer that a restart cut short says "PenguinHarness was closed or restarted". It said that the person had stopped it. The record behind it is `abort` with the `error_code` `server_shutdown`, and a run that was waiting to retry, or a subagent of that run, says the same.
- A reason that an older app does not know is no longer shown as a code.
