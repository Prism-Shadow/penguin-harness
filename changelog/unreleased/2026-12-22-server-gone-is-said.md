# The page says so while PenguinHarness is out of reach

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `server`, `cli`, `web`

[中文版](2026-12-22-server-gone-is-said.zh.md)

When PenguinHarness is closed or restarted, one line under the page's header says that it can't be reached. It stays for as long as that is true and goes by itself, and nothing on the page moves when it comes or goes. Before, a message showed for a few seconds and then nothing on screen said that anything was wrong.

## Details

- The page keeps trying by itself, at most five seconds apart while it is on screen, and asks at once when the person comes back to it or presses Try now. What may have happened, and after half a minute what to do, is behind the "?" in the line.
- The line fits the air under a page's title and above a conversation's first message, at every width, so it covers no text. A page without that air gets a row for it at its top.
- PenguinHarness that hangs counts as out of reach too: the connection stands, and nothing comes over it. The same goes for a line that died without being closed. After a press that gets no answer the page finds out within six seconds. A message given up on after 20 seconds without an answer is not sent later, when it goes on, whether it waited for its turn, for a slow folder or for another machine.
- Answering an approval says why when it fails. It failed without a word.
- A request that goes unanswered no longer blames the network.
- A connection that is back within two seconds says nothing.
- Requests that fail only because PenguinHarness is out of reach show no message of their own while the line stands. That something was not saved or sent is said once PenguinHarness is back.
- An answer that a restart cut short says "PenguinHarness was closed or restarted". It said that the person had stopped it. The record behind it is `abort` with the `error_code` `server_shutdown`, and a run that was waiting to retry, or a subagent of that run, says the same.
- A screen reader hears that an answer was interrupted. It heard that the reply had finished.
- A reason that an older app does not know is no longer shown as a code.
